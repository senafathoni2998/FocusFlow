import { randomUUID } from "crypto"
import type { Prisma } from "@prisma/client"
import type { Language } from "@/lib/i18n"
import { priorityRankOf } from "@/lib/taskConstants"
import type { UserClock } from "@/lib/userClock"

/**
 * What is in a demo: the week of Alex. Every day and hour in it is counted from when the
 * visitor comes, by their own clock, or there would be nothing for today a week from now.
 */
export interface Sample {
  user: Pick<Prisma.UserCreateInput, "name" | "focusGoalMin"> & { dayMinutes: number[] }
  lists: Prisma.ListCreateManyInput[]
  tags: Prisma.TagCreateManyInput[]
  goals: Prisma.GoalCreateManyInput[]
  rules: Prisma.RecurrenceRuleCreateManyInput[]
  tasks: Prisma.TaskCreateManyInput[]
  taskTags: Prisma.TaskTagCreateManyInput[]
  reminders: Prisma.ReminderCreateManyInput[]
  habits: Prisma.HabitCreateManyInput[]
  checkIns: Prisma.HabitCheckInCreateManyInput[]
  sessions: Prisma.FocusSessionCreateManyInput[]
  views: Prisma.SavedFilterCreateManyInput[]
}

/** English, and how that is said in Indonesian. */
type Said = [string, string]

const LISTS = {
  work: [["Work", "Kerja"], "primary"],
  home: [["Home", "Rumah"], "success"],
  learning: [["Learning", "Belajar"], "warning"],
  side: [["Side project", "Proyek sampingan"], "danger"],
} satisfies Record<string, [Said, string]>

const TAGS = {
  money: ["money", "uang"],
  errands: ["errands", "urusan"],
  writing: ["writing", "tulisan"],
  design: ["design", "desain"],
  calls: ["calls", "telepon"],
  meetings: ["meetings", "rapat"],
  travel: ["travel", "perjalanan"],
} satisfies Record<string, Said>

interface Told {
  title: Said
  note?: Said
  /** How many days from today it is due. */
  on?: number
  list?: keyof typeof LISTS
  tags?: (keyof typeof TAGS)[]
  priority?: "low" | "medium" | "high"
  minutes?: number
  /** One of those that the goal of launching the site is counted by. */
  site?: true
  started?: true
  done?: Date
  /** In so many minutes from now. */
  rings?: number
  /** So many minutes ago, each time for a session. */
  worked?: number[]
  repeats?: { freq: string; interval?: number; byWeekday?: number[] }
  /** And whether it is done. */
  steps?: [Said, boolean][]
  /** How many days ago it was written down. */
  age?: number
  putOff?: number
}

const MINUTE = 60_000
const WEEKS = 16 // as many as the page of a habit shows

export function sampleFor(language: Language, clock: UserClock, userId: string): Sample {
  const say = ([english, indonesian]: Said) => (language === "id" ? indonesian : english)
  const { now } = clock
  /** Midnight, so many days from today: as due dates are kept. */
  const day = (n: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + n)
  /** The same for what is kept as a day, in UTC. */
  const date = (n: number) => new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() + n))
  const weekday = (n: number) => day(n).getDay()
  const at = (n: number, hour: number, minute = 0) =>
    clock.momentOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() + n, hour, minute))
  const ago = (minutes: number) => new Date(Date.now() - minutes * MINUTE)
  /** That long ago, but today: some come right after midnight. */
  const earlier = (minutes: number) => new Date(Math.max(ago(minutes).getTime(), at(0, 0).getTime()))
  // By chance, and the same for everybody.
  let seed = 7
  const chance = () => (seed = (seed * 48271) % 2147483647) / 2147483647

  const working = (n: number) => weekday(n) > 0 && weekday(n) < 6
  const from = (n: number, fits: (n: number) => boolean): number => (fits(n) ? n : from(n + 1, fits))
  const soon = from(1, working)
  const full = from(soon + 1, (n) => n > 2 && working(n)) // has more to do than hours
  const sunday = from(1, (n) => weekday(n) === 0)

  const open: Told[] = [
    { title: ["Renew the domain name", "Perpanjang nama domain"], on: -1, priority: "high", list: "side", tags: ["money"], minutes: 10, site: true },
    { title: ["Return the library books", "Kembalikan buku perpustakaan"], on: -2, priority: "low", list: "home", tags: ["errands"], minutes: 20, putOff: 3 },
    { title: ["Send the invoice", "Kirim invoice"], on: 0, priority: "high", list: "work", tags: ["money"], minutes: 15 },
    {
      title: ["Write the case study", "Tulis studi kasus"],
      note: [
        "**What it needs**\n\n- the problem, in two sentences\n- one picture per feature\n- what I would do differently",
        "**Yang dibutuhkan**\n\n- masalahnya, dalam dua kalimat\n- satu gambar untuk tiap fitur\n- apa yang akan kulakukan dengan cara lain",
      ],
      on: 0, priority: "high", list: "side", tags: ["writing"], minutes: 90, site: true, started: true, rings: 120, worked: [70, 35],
      steps: [
        [["Collect the numbers", "Kumpulkan angkanya"], true],
        [["Draft the outline", "Susun kerangkanya"], true],
        [["Take the screenshots", "Ambil tangkapan layar"], false],
        [["Ask Kim to read it", "Minta Kim membacanya"], false],
      ],
    },
    { title: ["Review the checkout designs", "Tinjau desain halaman bayar"], on: 0, priority: "medium", list: "work", tags: ["design"], minutes: 45 },
    { title: ["Call the dentist", "Telepon dokter gigi"], on: 0, priority: "medium", tags: ["calls"], minutes: 10, rings: 10 },
    { title: ["Water the plants", "Siram tanaman"], on: 0, list: "home", minutes: 5, repeats: { freq: "daily", interval: 3 } },

    { title: ["Team retro", "Retro tim"], on: soon, priority: "medium", list: "work", tags: ["meetings"], minutes: 60 },
    { title: ["Buy food for the weekend", "Belanja untuk akhir pekan"], on: 1, list: "home", tags: ["errands"], minutes: 40 },
    { title: ["Kanji: chapter 12", "Kanji: bab 12"], on: 1, list: "learning", minutes: 30, repeats: { freq: "weekly", byWeekday: [weekday(1)] } },
    { title: ["Call grandma", "Telepon Nenek"], on: 2, priority: "medium", tags: ["calls"], minutes: 30 },
    { title: ["Clean the bike", "Bersihkan sepeda"], on: 2, list: "home", minutes: 45 },
    { title: ["Long run by the river", "Lari jauh di tepi sungai"], on: sunday, minutes: 75, repeats: { freq: "weekly", byWeekday: [0] } },
    { title: ["Kick-off for the booking flow", "Rapat awal alur pemesanan"], on: full, priority: "high", list: "work", tags: ["meetings"], minutes: 90 },
    { title: ["Prepare the user interviews", "Siapkan wawancara pengguna"], on: full, priority: "high", list: "work", tags: ["design"], minutes: 120 },
    { title: ["Test the site on old phones", "Coba situsnya di HP lama"], on: full, priority: "medium", list: "side", minutes: 60, site: true },
    { title: ["Expense report", "Laporan pengeluaran"], on: full, priority: "low", list: "work", tags: ["money"], minutes: 30 },
    { title: ["Kanji: chapter 13", "Kanji: bab 13"], on: full + 1, list: "learning", minutes: 30 },
    { title: ["Pay the rent", "Bayar sewa"], on: 12, priority: "high", list: "home", tags: ["money"], minutes: 5, repeats: { freq: "monthly" } },
    { title: ["Book the flights to Osaka", "Pesan tiket ke Osaka"], on: 18, priority: "medium", tags: ["travel"], minutes: 45 },

    { title: ["Rewrite the About page", "Tulis ulang halaman Tentang"], list: "side", tags: ["writing"], priority: "medium", minutes: 60, site: true, started: true },
    { title: ["Try the new climbing gym", "Coba tempat panjat tebing baru"], list: "home", age: 45 },
    { title: ["Compare noise-cancelling headphones", "Bandingkan headphone peredam bising"], tags: ["money"], priority: "low" },
  ]
  const finished: Told[] = [
    { title: ["Plan the week", "Rencanakan pekan ini"], on: 0, list: "work", minutes: 20, done: earlier(200) },
    { title: ["Answer the landlord", "Balas pemilik rumah"], on: 0, list: "home", tags: ["calls"], minutes: 10, done: earlier(175) },
    { title: ["Fix the contact form", "Perbaiki formulir kontak"], on: 0, list: "side", priority: "high", minutes: 60, site: true, done: earlier(40), worked: [150, 115] },
    { title: ["Share the test plan", "Bagikan rencana pengujian"], list: "work", done: at(-1, 10) },
    { title: ["Pick up the parcel", "Ambil paket"], list: "home", tags: ["errands"], done: at(-1, 17) },
    { title: ["Kanji: chapter 11", "Kanji: bab 11"], list: "learning", done: at(-2, 19) },
    { title: ["Update the changelog", "Perbarui catatan perubahan"], list: "work", done: at(-2, 11) },
    { title: ["Call the insurance", "Telepon asuransi"], tags: ["calls"], done: at(-2, 14) },
    { title: ["Choose the typeface", "Pilih jenis huruf"], list: "side", tags: ["design"], site: true, done: at(-3, 15) },
    { title: ["Clean the kitchen", "Bersihkan dapur"], list: "home", done: at(-4, 10) },
    { title: ["Interview notes", "Catatan wawancara"], list: "work", tags: ["writing"], done: at(-5, 16) },
    { title: ["Order printer paper", "Pesan kertas printer"], list: "home", tags: ["errands"], done: at(-5, 9) },
    { title: ["Write the home page", "Tulis halaman depan"], list: "side", tags: ["writing"], site: true, done: at(-6, 11) },
    { title: ["Quarterly review", "Tinjauan triwulan"], list: "work", tags: ["meetings"], done: at(-7, 15) },
    { title: ["Budget for next month", "Anggaran bulan depan"], tags: ["money"], done: at(-8, 20) },
    { title: ["Kanji: chapter 10", "Kanji: bab 10"], list: "learning", done: at(-9, 19) },
    { title: ["Fix the bike light", "Perbaiki lampu sepeda"], list: "home", done: at(-10, 18) },
    { title: ["Set up the hosting", "Siapkan hosting"], list: "side", site: true, done: at(-11, 14) },
    { title: ["Accessibility check", "Periksa aksesibilitas"], list: "work", tags: ["design"], done: at(-12, 13) },
    { title: ["Sketch the layout", "Buat sketsa tata letak"], list: "side", tags: ["design"], site: true, done: at(-17, 10) },
  ]

  const lists = Object.entries(LISTS).map(([key, [name, color]], order) => ({ key, id: randomUUID(), userId, name: say(name), color, order }))
  const tags = Object.entries(TAGS).map(([key, name], order) => ({ key, id: randomUUID(), userId, name: say(name), order }))
  const idOf = (rows: { key: string; id: string }[], key: string) => rows.find((row) => row.key === key)!.id

  const goal = (title: Said, icon: string, color: string, days: number, progress: Partial<Prisma.GoalCreateManyInput>) => ({
    id: randomUUID(), userId, title: say(title), icon, color, targetDate: date(days), createdAt: ago((230 - days) * 24 * 60), ...progress,
  })
  const site = goal(["Launch the portfolio site", "Terbitkan situs portofolio"], "🚀", "danger", 24, { progressType: "tasks" })
  const goals = [
    goal(["Run 500 km", "Lari sejauh 500 km"], "🏃", "success", 120, { progressType: "numeric", targetValue: 500, currentValue: 318.4, unit: "km" }),
    site,
    goal(["Read 24 books", "Baca 24 buku"], "📚", "warning", 170, { progressType: "numeric", targetValue: 24, currentValue: 11, unit: say(["books", "buku"]) }),
    goal(["Finish the Japanese course", "Selesaikan kursus bahasa Jepang"], "🗾", "primary", 75, { progressType: "manual", manualProgress: 62 }),
  ].map((row, order) => ({ ...row, order }))

  const rules: Sample["rules"] = []
  const taskTags: Sample["taskTags"] = []
  const reminders: Sample["reminders"] = []
  const tasks: Sample["tasks"] = []
  const sessions: Sample["sessions"] = []
  const session = (startTime: Date, taskId?: string) =>
    sessions.push({
      id: randomUUID(), userId, type: "pomodoro", status: "completed", duration: 25 * 60, taskId,
      startTime, endTime: new Date(startTime.getTime() + 25 * MINUTE),
    })
  const add = (told: Told, parentTaskId?: string) => {
    const { title, note, on, list, minutes, started, done, rings, repeats, steps = [], age = 6, putOff = 0, worked = [] } = told
    const id = randomUUID()
    const rule = repeats && { id: randomUUID(), userId, ...repeats, anchorDate: on === undefined ? null : day(on) }
    if (rule) rules.push(rule)
    const priority = told.priority ?? "none"
    const written = done ? new Date(done.getTime() - 3 * 24 * 60 * MINUTE) : ago(age * 24 * 60)
    tasks.push({
      id, userId, title: say(title), description: note && say(note),
      status: done ? "completed" : started ? "in-progress" : "todo",
      completedAt: done, priority, priorityRank: priorityRankOf(priority),
      dueDate: on === undefined ? null : day(on), timeEstimateMin: minutes, postponed: putOff, order: (tasks.length + 1) * 10,
      listId: list && idOf(lists, list), goalId: told.site && site.id, recurrenceId: rule?.id, parentTaskId,
      createdAt: written, updatedAt: done ?? written,
    })
    taskTags.push(...(told.tags ?? []).map((tag) => ({ taskId: id, tagId: idOf(tags, tag) })))
    for (const minutes of worked) session(ago(minutes), id)
    if (rings) reminders.push({ id: randomUUID(), userId, taskId: id, triggerAt: ago(-rings) })
    steps.forEach(([step, ready], i) => add({ title: step, list, done: ready ? earlier(120 - 20 * i) : undefined }, id))
  }
  for (const told of [...open, ...finished]) add(told)

  const habit = (name: Said, icon: string, color: string, way: Partial<Prisma.HabitCreateManyInput>) => ({
    id: randomUUID(), userId, name: say(name), icon, color, createdAt: ago(WEEKS * 7 * 24 * 60), ...way,
  })
  const [water, read, run, walk, stretch] = [
    habit(["Drink water", "Minum air"], "💧", "primary", { goalType: "amount", targetAmount: 8, unit: say(["glasses", "gelas"]) }),
    habit(["Read", "Membaca"], "📖", "warning", { goalType: "amount", targetAmount: 20, unit: say(["pages", "halaman"]) }),
    habit(["Run", "Lari"], "🏃", "success", { frequencyType: "weekly", weeklyTarget: 3 }),
    habit(["Walk", "Jalan kaki"], "🚶", "danger", { goalType: "amount", targetAmount: 10_000, unit: say(["steps", "langkah"]) }),
    habit(["Stretch", "Peregangan"], "🧘", "success", { weekdays: [1, 2, 3, 4, 5] }),
  ]
  const checkIns: Sample["checkIns"] = []
  const count = (of: typeof water, n: number, amount: number) => checkIns.push({ id: randomUUID(), habitId: of.id, date: date(n), amount })
  for (let i = WEEKS * 7; i >= 1; i--) {
    const often = 0.92 - (0.3 * i) / (WEEKS * 7) // more and more so
    const kept = (always: number) => i <= always || chance() < often
    if (kept(17)) count(read, -i, 20 + Math.floor(chance() * 25))
    else if (chance() < 0.5) count(read, -i, 5 + Math.floor(chance() * 12))
    if (kept(6)) count(water, -i, 8 + Math.floor(chance() * 3))
    else if (chance() < 0.85) count(water, -i, 3 + Math.floor(chance() * 5))
    if (chance() < ([0, 2, 4].includes(weekday(-i)) ? often + 0.06 : 0.1)) count(run, -i, 1)
    count(walk, -i, chance() < often - 0.05 ? 10_000 + Math.floor(chance() * 5200) : 3200 + Math.floor(chance() * 6300))
    if (working(-i) && kept(9)) count(stretch, -i, 1)
  }
  count(water, 0, 5)
  count(read, 0, 24)
  count(walk, 0, 6240)

  // What is done at a desk. One that says how long it takes would say that it took much longer.
  const desk = ["work", "side", "learning"].map((key) => idOf(lists, key))
  const long = tasks.filter((t) => t.completedAt && !t.timeEstimateMin && !t.parentTaskId && desk.includes(t.listId ?? ""))
  for (let i = 30; i >= 1; i--) {
    const many = working(-i) ? 3 + Math.floor(chance() * 5) : Math.floor(chance() * 3)
    for (const [hour, minute] of [[9, 0], [9, 35], [10, 10], [10, 45], [14, 0], [15, 35], [16, 10], [20, 35]].slice(0, many)) {
      const start = at(-i, hour, minute)
      const unfinished = long.filter((t) => (t.completedAt as Date).getTime() >= start.getTime() + 25 * MINUTE)
      session(start, unfinished[Math.floor(chance() * unfinished.length)]?.id)
    }
  }

  return {
    user: { name: "Alex", focusGoalMin: 150, dayMinutes: [180, 240, 240, 240, 240, 240, 180] },
    lists: lists.map(({ key: _, ...row }) => row),
    tags: tags.map(({ key: _, ...row }) => row),
    goals, rules, tasks, taskTags, reminders, habits: [water, read, run, walk, stretch].map((row, order) => ({ ...row, order })), checkIns, sessions,
    views: [
      { id: randomUUID(), userId, name: say(["High priority this week", "Prioritas tinggi pekan ini"]), query: "horizon=thisWeek&priority=high", order: 0 },
      { id: randomUUID(), userId, name: say(["Waiting for a call", "Perlu ditelepon"]), query: `tags=${idOf(tags, "calls")}`, order: 1 },
    ],
  }
}
