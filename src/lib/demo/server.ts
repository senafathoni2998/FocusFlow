import { randomUUID } from "crypto"
import { chosenLanguage } from "@/lib/i18n/server"
import { prisma } from "@/lib/prisma"
import { clientKey, rateLimit } from "@/lib/rateLimit"
import { userClock } from "@/lib/userClock"
import { DEMO_MAIL, DEMO_MS, isDemo, setDemo } from "."
import { sampleFor } from "./sample"

const HOUR = 60 * 60_000
const FROM_ONE = { limit: 10, windowMs: HOUR }
const ALTOGETHER = 120
const AT_ONCE = 60

/** Not kept by rateLimit: that forgets the oldest when somebody makes up enough addresses. */
let hour = { began: 0, started: 0 }

/** No other account is ever deleted from here. */
const DEMOS = { email: { endsWith: DEMO_MAIL } }

/** When the server starts, and before it answers anybody: see instrumentation.ts. */
export async function openDemo(): Promise<void> {
  if (!/^(true|1|yes|on)$/i.test((process.env.DEMO ?? "").trim())) return
  const others = await accountsOfPeople()
  if (others > 0) {
    // DEMO on the wrong server. Nobody is let in there without a password.
    console.error(`[demo] No demo here: the database has ${others} account(s) that are none.`)
    return
  }
  setDemo(true)
  const sweep = () => sweepDemos().catch((error) => console.error("[demo] Not cleared away:", error))
  setInterval(sweep, 10 * 60_000).unref()
}

async function accountsOfPeople(): Promise<number> {
  for (;;) {
    try {
      return await prisma.user.count({ where: { NOT: DEMOS } })
    } catch (error) {
      console.error("[demo] The database does not answer yet.", error)
      await new Promise((resolve) => setTimeout(resolve, 5_000))
    }
  }
}

/** Deletes those that are over, with all that is in them. */
export async function sweepDemos() {
  await prisma.user.deleteMany({ where: { ...DEMOS, createdAt: { lte: new Date(Date.now() - DEMO_MS) } } })
}

/** There is no way back into one, so signing out deletes it. */
export async function endDemo(userId: string | undefined) {
  if (isDemo() && userId) await prisma.user.deleteMany({ where: { id: userId, ...DEMOS } })
}

/** A new account with a week in it, for the sign-in to go on with. Null when there is none to be had. */
export async function startDemo(request: Request) {
  if (!isDemo()) return null
  // Behind Cloudflare and another proxy the usual header names Cloudflare, for everybody.
  const visitor = request.headers.get("cf-connecting-ip") ?? clientKey(request)
  if (Date.now() - hour.began >= HOUR) hour = { began: Date.now(), started: 0 }
  if (hour.started >= ALTOGETHER || !rateLimit(`demo:from:${visitor}`, FROM_ONE).allowed) {
    console.warn("[demo] Not started: too many within an hour.")
    return null
  }
  hour.started++

  const since = Date.now()
  await sweepDemos()
  const tooMany = await prisma.user.findMany({
    where: DEMOS, orderBy: { createdAt: "desc" }, skip: AT_ONCE - 1, select: { id: true },
  })
  if (tooMany.length) await prisma.user.deleteMany({ where: { id: { in: tooMany.map((user) => user.id) }, ...DEMOS } })

  const [language, clock] = await Promise.all([chosenLanguage(), userClock()])
  const id = randomUUID()
  const email = id + DEMO_MAIL
  const { user, ...has } = sampleFor(language, clock, id)
  await prisma.$transaction([
    prisma.user.create({ data: { id, email, password: "!", ...user } }), // no hash, so nothing matches it
    prisma.list.createMany({ data: has.lists }),
    prisma.tag.createMany({ data: has.tags }),
    prisma.goal.createMany({ data: has.goals }),
    prisma.recurrenceRule.createMany({ data: has.rules }),
    prisma.task.createMany({ data: has.tasks }),
    prisma.taskTag.createMany({ data: has.taskTags }),
    prisma.reminder.createMany({ data: has.reminders }),
    prisma.habit.createMany({ data: has.habits }),
    prisma.habitCheckIn.createMany({ data: has.checkIns }),
    prisma.focusSession.createMany({ data: has.sessions }),
    prisma.savedFilter.createMany({ data: has.views }),
  ])
  return { id, email, name: user.name, since }
}
