#!/usr/bin/env node
/**
 * Gives an account a new password, for whoever has forgotten theirs.
 *
 *   npm run password -- you@example.com
 *
 * On a server it runs in the image for the migrations: see docs/DEPLOY.md. It makes the
 * password up, for what is typed into a command stays in the history of the shell. All that
 * got in with the old one is out, as after a change in Settings (`signOutElsewhere`).
 */
import "dotenv/config"
import { randomInt } from "node:crypto"
import { PrismaPg } from "@prisma/adapter-pg"
import prismaClient from "@prisma/client"
import bcrypt from "bcryptjs"

const prisma = new prismaClient.PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
})

/** Without what looks alike: 0 and o, 1 and l and i. */
const LETTERS = "abcdefghjkmnpqrstuvwxyz23456789"
const four = () => Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join("")

async function main(email = "") {
  // To Postgres this is a pattern, in which "_" is any letter: it would be somebody else's.
  const literally = email.trim().replace(/[\\%_]/g, "\\$&")
  const account = await prisma.user.findFirst({
    where: { email: { equals: literally, mode: "insensitive" } },
    select: { id: true, email: true },
  })
  if (!account) {
    const all = await prisma.user.findMany({ select: { email: true }, orderBy: { createdAt: "asc" }, take: 20 })
    console.error(email ? `There is no account with the email "${email}".` : "Which account? Its email goes at the end.")
    console.error("There is:")
    for (const other of all) console.error(`  ${other.email}`)
    process.exitCode = 1
    return
  }

  const password = [four(), four(), four(), four()].join("-")
  const hashed = await bcrypt.hash(password, 10)
  await prisma.$transaction([
    prisma.user.update({
      where: { id: account.id },
      data: { password: hashed, sessionsFrom: new Date(), calendarToken: null },
    }),
    prisma.pushSubscription.deleteMany({ where: { userId: account.id } }),
  ])
  console.log(`New password for ${account.email}: ${password}`)
  console.log("Every device is signed out. Sign in with it, and change it in Settings.")
}

await main(process.argv[2]).finally(() => prisma.$disconnect())
