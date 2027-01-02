# FocusFlow

A modern, single-user productivity app that blends **TickTick-class task management** with focus tracking. Organize tasks into lists with subtasks, tags, recurrence, reminders, and long-horizon date views; build habits and goals; run Pomodoro sessions; and get AI-powered insights and a chat assistant from the provider of your choice.

## Features

### Tasks
- **Today**: The page you start on: what is overdue, what is due, and the day's habits. Finish a task or move it to another day from its line, and take either back with Undo
- **Upcoming**: The next seven days as time: what is planned on each against the hours you have for tasks. Drag tasks between days, or let **Arrange** make them fit
- **Quick add**: One line, in English or Indonesian, becomes a whole task: `Pay rent every month on the 1st 9am 15m #home`, `Rapat besok malam jam 8`, `Gym setiap selasa dan jumat`
- **Open anywhere**: A task opens beside the page (`?task=…`), from any list, the search or a reminder, and saves while you type
- **Undo**: Finishing, moving and deleting can be taken back. Deleted tasks stay in Settings for 30 days
- **Lists & Inbox**: Group tasks into custom lists; anything without a list lives in the Inbox
- **Subtasks**: Break a task into a checklist of child tasks with a progress badge
- **Tags**: Free-form, per-user tags with AND filtering
- **Priorities & dates**: None/Low/Medium/High priority, a due date, and a "not before" date that keeps a task out of the way until then
- **Recurrence**: Every day, week, month or year, or every so many; on several days of the week; counted from the date or from when it is finished; for ever, until a date, or so many times. A new date in the open task moves the whole series; one from the Today or Upcoming page only that occurrence
- **Reminders**: One or more times per task, as in-app banners and browser notifications. They follow the task to another day, and can be put off
- **Multiple views**: Switch between **Board** (Kanban drag-and-drop), **List** (time-grouped), **Calendar** (month grid by due date), and **Matrix** (Eisenhower urgency × importance)
- **Smart lists / date horizons**: One-click views for Overdue, Today, Tomorrow, Next 7 Days, This Month, Next Month, This Year, Next Year, No Date, and a Custom range
- **Saved filters**: Name and save the current filter/sort/view combination as a reusable sidebar view

### Habits
- **Flexible frequency**: Every day, specific days of the week, or a number of times per week
- **Goal types**: Simple check-off ("achieve") or a target amount per day (e.g. 8 glasses of water, or 10,000 steps)
- **Counting**: One at a time with a button, or any amount typed in: what comes to it, or what the day comes to
- **Streaks & stats**: Current/best streaks (day- or week-based), monthly completion rate, and a GitHub-style contribution heatmap
- **Dashboard widget**: Quick check-ins from the dashboard

### Goals
- **Progress types**: Manual (0–100%), numeric (current/target with a unit), or **task-derived** (progress computed from linked tasks)
- **Pace**: For a goal with a date, whether it is on pace, by how much it is behind, and when it is done if it goes on like this
- **Lifecycle**: Active → achieved → archived, with a detail panel listing linked tasks
- **Dashboard widget**: Track active goals at a glance

### Your data
- **Export and import**: Everything in one JSON file, and back in on another server or account. Importing the same file again adds nothing twice
- **Calendar link**: Tasks with a date in Google Calendar or any other calendar that reads a link, repeats included. Only titles and dates are in it

### Focus & Insights
- **Pomodoro Timer**: Focus / Short Break / Long Break, each as long as you like (25/5/15 minutes to begin with), optionally tied to a task, with a goal for the day
- **Needs a decision**: Tasks that were put off again and again, are a week late, or have waited a month without a date
- **Productivity Dashboard**: Charts for focus time, sessions, and task completion, alongside goals and habits widgets
- **AI-Powered Insights**: Personalized productivity recommendations generated from your data
- **AI Assistant**: A chat assistant (with function/tool calling) that can read and act on your tasks, goals, habits, and reminders — powered by the AI provider you pick in Settings

## Tech Stack

- **Framework**: Next.js 15 (App Router) with React 19
- **Language**: TypeScript
- **Styling**: Tailwind CSS
- **Database**: PostgreSQL with Prisma ORM 7 (`@prisma/adapter-pg`)
- **Authentication**: NextAuth.js v5 (credentials provider)
- **Drag & drop**: dnd-kit
- **Charts**: Recharts
- **Dates**: date-fns
- **Markdown**: react-markdown + remark-gfm (for chat rendering)
- **Validation**: Zod
- **AI**: OpenAI SDK against any OpenAI-compatible provider — **Groq (default)**, OpenAI, Anthropic (Claude), DeepSeek, or Google Gemini
- **Password Hashing**: bcryptjs
- **Testing**: Jest + Testing Library, and Playwright for what takes a real browser and database

## Getting Started

### Prerequisites

- Node.js 22.12+ (Node 24 recommended) and npm
- PostgreSQL database
- An API key for at least one AI provider (optional, for AI insights & assistant) — Groq is the default: [https://console.groq.com/](https://console.groq.com/)

### Installation

1. Clone the repository:
```bash
git clone <repository-url>
cd Focus_Flow
```

2. Install dependencies:
```bash
npm install
```

3. Set up environment variables:
```bash
cp .env.example .env
```

Edit `.env` and set your values:
```env
# Database
DATABASE_URL="postgresql://user:password@localhost:5432/focusflow"

# NextAuth
NEXTAUTH_URL="http://localhost:3000"
NEXTAUTH_SECRET="your-auth-secret-here"

# AI provider (default). Options: groq | openai | anthropic | deepseek | gemini
AI_PROVIDER="groq"
GROQ_API_KEY="your-groq-api-key-here"
```

Generate a `NEXTAUTH_SECRET`:
```bash
openssl rand -base64 32
```

4. Set up the database (applies the committed migrations, then generates the client):
```bash
npx prisma migrate deploy
npx prisma generate
```

5. Run the development server:
```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### Running tests

```bash
npm test              # run the Jest suite once
npm run test:watch    # watch mode
npm run test:coverage # coverage report
npm run test:e2e      # Playwright, against a production build and a database of its own
npm run test:e2e:demo # the same for a demo, which takes another server and database
```

GitHub runs the unit tests and the browser tests for every pull request and on `main`.
What a failed browser test saw is kept with its run for a week: download it, and open it
with `npx playwright show-trace <trace.zip>`.

### Deploying a public instance

A VPS, a domain, and
`docker compose -f docker-compose.prod.yml --env-file .env.prod up -d`: Caddy
terminates TLS with an automatic Let's Encrypt certificate, Postgres stays
unreachable from outside, and sign-up starts **closed** (`ALLOW_SIGNUP=false`)
so a public server does not accept strangers. Step by step — including how to
create the one account Google Play's reviewers need — in
[`docs/DEPLOY.md`](docs/DEPLOY.md). Backups, restores and upkeep are in
[`DEPLOYMENT.md`](DEPLOYMENT.md).

### A demo (optional)

For people who want to look and not sign up: a second copy of the app with `DEMO=true`
and a database of its own. Its first page has one button. Whoever presses it gets an
account with a week of sample data, in English or Indonesian, and all of it is deleted
when they leave or after three hours. A demo asks no AI model, sends no push, and takes
in no files, whatever keys it has. [`docs/DEPLOY.md`](docs/DEPLOY.md#7-a-demo-optional)
has the services to add.

### Background reminders (optional)

Task reminders already arrive two ways with no setup: an in-app banner while a
tab is open, and a system notification on the Android app while it is running.
Both need something to be running. This third channel delivers them **with the
browser closed**.

It is off unless you configure it, and a deployment that skips this section
behaves exactly as it did before.

**1. Generate a VAPID key pair — once.**

```bash
npm run push:keys >> .env
```

Keep the result. The public half is baked into every subscription a browser
hands back, so regenerating invalidates all of them: existing rows start failing
with `403`, the dispatcher deletes them, and everyone has to turn push on again.

**2. Set a cron secret** in `.env`:

```bash
CRON_SECRET="$(openssl rand -hex 32)"
```

**3. Run the dispatcher on a schedule.** This is the part that needs
infrastructure, and there is no way around it — a closed browser means nothing
client-side is running to notice a reminder came due, so something external has
to ask:

```cron
* * * * * curl -fsS --max-time 50 -X POST http://localhost:3000/api/cron/reminders \
    -H "Authorization: Bearer $CRON_SECRET" >/dev/null
```

A cron line rather than a timer inside the app, because nothing inside a Next.js
process can be relied on to tick: `next start` gets restarted, may run as several
instances (each firing its own duplicate), and serverless keeps no process
between requests.

The response is a summary — `{"users":1,"delivered":2,"pruned":0,"deferred":0}` —
so you can tell whether it is working. `"skipped": true` means no VAPID keys are
configured. With `CRON_SECRET` unset the route refuses everything rather than
defaulting open.

**4. Turn it on per browser** in Settings → Background reminders, then hit
**Send a test notification** — push fails silently, so this is the difference
between knowing it works and finding out days later that step 3 was missed.

The same card lists every browser signed up, each removable. That list is the
only way to revoke a machine you are not sitting at: unsubscribing goes through
the browser's own PushManager, which can only ever reach the browser doing the
asking.

Notes worth knowing before you enable it:

- **A reminder still fires exactly once, across all three channels.** They race
  for the same `dispatchedAt` claim, and push usually wins because its cron runs
  every minute — so when push is on, the in-app banner mostly stops appearing.
  Same reminder, delivered somewhere you will actually see it.
- **Nothing is claimed unless a push was accepted for it.** No subscriptions, no
  keys, or a push service that is down all leave the reminder undispatched for
  the tab or the phone to deliver instead.
- **Browsers refuse service workers outside a secure context**, so this needs
  `https` (or `localhost`). The Settings card says so rather than failing
  opaquely.

## Usage

### 1. Sign Up & Sign In
- Visit the home page, click "Sign Up", and create an account with email + password
- Sign in, and you start on the **Today** page
- A forgotten password: `npm run password -- you@example.com` gives the account a new one. On a server, see [docs/DEPLOY.md](docs/DEPLOY.md#a-forgotten-password)

### 2. Manage Tasks
- **Today** has what is due now. What you type there without a date is for today
- Everything else is in the **Tasks** workspace
- Type a task into the bar, or press **+ New Task** for the whole form. Press its title to open it: steps, notes, dates, repeats, reminders, list, goal and tags are saved as you change them
- **Upcoming** shows whether the week fits. Set your **Hours a day** there first
- Switch views (Board / List / Calendar / Matrix) and use the sidebar smart lists (Today, This Month, etc.), lists, tags, and saved filters to slice your work

### 3. Build Habits
- Go to **Habits**, add a habit with an icon, color, frequency, and goal type
- Check in daily; watch streaks, monthly rate, and the heatmap grow

### 4. Track Goals
- Go to **Goals**, create a goal with manual, numeric, or task-derived progress
- Link tasks to a task-derived goal so completing them advances the goal automatically

### 5. Use the Pomodoro Timer
- Go to **Timer** and pick Focus, Short Break or Long Break. **Lengths and goal** sets how long each is, and how much focus is enough for a day
- Optionally associate a task, then Start. The session goes on while you use other pages, close the tab or let the laptop sleep: a bar at the bottom of every page shows it
- A sound plays when it completes. Only completed Focus sessions count as focus time

### 6. Review Analytics & Ask the Assistant
- The **Dashboard** shows focus time, sessions, task-completion stats, AI insights, and goals/habits widgets
- Open the chat assistant (bottom-right) to ask about — or make changes to — your tasks, goals, habits, and reminders
- Choose your AI provider on the **Settings** page

### 7. Settings
- Your name and password. Changing the password signs out every other browser and phone
- Light or dark, and English or Indonesian, for this browser
- The calendar link, deleted tasks, a copy of all your data, bringing such a copy in, and the end of the account

## Project Structure

```
Focus_Flow/
├── prisma/
│   ├── schema.prisma              # Database schema
│   └── migrations/                # Committed SQL migrations
├── src/
│   ├── app/
│   │   ├── api/
│   │   │   ├── auth/[...nextauth]/ # NextAuth API
│   │   │   ├── auth/signup/        # Sign-up endpoint
│   │   │   ├── analytics/          # Analytics data
│   │   │   ├── ai/insights/        # AI recommendations
│   │   │   ├── calendar/           # The calendar link: no session, its token is the key
│   │   │   ├── chat/               # AI assistant (tool calling)
│   │   │   ├── export/, import/    # All the data, out and in
│   │   │   ├── reminders/          # Due reminders, and putting one off
│   │   │   └── v1/                 # REST API of the phone app (bearer tokens)
│   │   ├── auth/{signin,signup}/   # Auth pages
│   │   ├── today/                  # Today: the first page after signing in
│   │   ├── upcoming/               # The week as time
│   │   ├── tasks/                  # Tasks workspace (board/list/calendar/matrix)
│   │   ├── timer/                  # Pomodoro timer
│   │   ├── habits/                 # Habits
│   │   ├── goals/                  # Goals
│   │   ├── dashboard/              # Dashboard
│   │   ├── settings/               # Settings
│   │   ├── actions/                # Server actions (tasks, lists, tags, habits, goals, …)
│   │   ├── layout.tsx              # Root layout
│   │   └── page.tsx                # Home page
│   ├── components/
│   │   ├── today/                  # Today page: its lines, move menu, Undo
│   │   ├── upcoming/               # The week, its days and hours
│   │   ├── tasks/                  # Workspace, board, views, and the panel of an open task
│   │   ├── habits/                 # Habit board, rows, heatmap, detail
│   │   ├── goals/                  # Goal board, cards, detail
│   │   ├── timer/                  # Pomodoro timer
│   │   ├── dashboard/              # Dashboard widgets & charts
│   │   ├── chat/                   # AI assistant widget
│   │   ├── reminders/             # Reminder dispatcher
│   │   ├── settings/               # The cards of the Settings page
│   │   ├── ui/                     # Reusable UI components
│   │   └── Navigation.tsx          # Navigation bar
│   ├── lib/
│   │   ├── prisma.ts               # Prisma client
│   │   ├── auth.ts                 # NextAuth config
│   │   ├── aiProviders.ts          # Multi-provider AI registry & client
│   │   ├── openai.ts               # Insights generation
│   │   ├── chatAssistant.ts        # Assistant helpers
│   │   ├── dateHorizon.ts          # Smart-list date ranges
│   │   ├── taskFilters.ts          # Task filtering/sorting
│   │   ├── recurrence.ts           # Recurrence engine
│   │   ├── quickAddParser.ts       # Reads a line into a task
│   │   ├── week.ts                 # The week as time, and Arrange
│   │   ├── openTask.ts / note.ts   # The open task in the address; what is said, with Undo
│   │   ├── i18n/                   # English and Indonesian
│   │   ├── services/               # What the pages and the REST API share
│   │   ├── habitStats.ts           # Habit streaks/stats
│   │   ├── goalStats.ts            # Goal progress
│   │   ├── subtasks.ts / savedFilters.ts / taskConstants.ts / ...
│   └── types/                      # TypeScript types
├── palette.ts                      # Every colour, in the light and in the dark
├── .env                            # Environment variables
├── .env.example                    # Environment template
└── README.md
```

## Database Schema

Core models (see `prisma/schema.prisma` for the full definition):

- **User** — id, email, password (hashed), name, `aiProvider` preference, session lengths and goal, hours per weekday, `sessionsFrom` (sign-ins before it are over), timestamps
- **Trash** — a copy of a deleted task with all that hung on it, for 30 days
- **Task** — title, description, status (todo/in-progress/completed/wont-do), priority, start/due dates, order, subtasks (self-relation), `listId`, tags, `recurrenceId`, `goalId`, reminders, timestamps
- **List** — per-user task container (null list = Inbox)
- **Tag** / **TaskTag** — normalized per-user tags and the task↔tag join
- **RecurrenceRule** — freq/interval/byWeekday/anchor/until/count for repeating tasks
- **Reminder** — absolute `triggerAt` + `dispatchedAt` for a task, and `snoozedFrom` once it was put off
- **Habit** / **HabitCheckIn** — habit definition (frequency/goal type) and per-day check-ins
- **Goal** — outcome with manual/numeric/task-derived progress, status, optional deadline
- **SavedFilter** — a named, canonicalized task-view query
- **FocusSession** — Pomodoro/break sessions tied to a user and optionally a task

## AI Providers

FocusFlow's assistant and insights run on any OpenAI-SDK-compatible provider. Add a key for each provider you want to use, then pick the active one on the **Settings** page (per-user). `AI_PROVIDER` sets the default when a user hasn't chosen one.

| Provider | Env key | Default model | Get a key |
|----------|---------|---------------|-----------|
| Groq (gpt-oss) — default | `GROQ_API_KEY` | `openai/gpt-oss-120b` | [console.groq.com](https://console.groq.com/) |
| OpenAI (GPT) | `OPENAI_API_KEY` | `gpt-6-luna` | [platform.openai.com](https://platform.openai.com/api-keys) |
| Claude (Anthropic) | `ANTHROPIC_API_KEY` | `claude-haiku-5-5` | [console.anthropic.com](https://console.anthropic.com/) |
| DeepSeek | `DEEPSEEK_API_KEY` | `deepseek-flash` | [platform.deepseek.com](https://platform.deepseek.com/) |
| Gemini (Google) | `GEMINI_API_KEY` | `gemini-3.6-flash` | [aistudio.google.com](https://aistudio.google.com/apikey) |

Override any model with the matching `*_MODEL` env var (e.g. `OPENAI_MODEL`), and the one that writes the dashboard insights, and says what the assistant has just done, with `*_INSIGHTS_MODEL` (at Groq a smaller one: `openai/gpt-oss-20b`). Provider selection, the defaults and what each model has to be told live in `src/lib/aiProviders.ts`.

Models do not last: their makers switch them off, some after less than two years. The assistant then says which model is gone, and the insights and the weekly review go on without AI. Setting `*_MODEL` to a newer one helps at once, without a new version of the app.

## Deployment

### Vercel (Recommended)

1. Push your code to GitHub

2. Set up a PostgreSQL database (Vercel Postgres, Supabase, Neon, …) and get the connection string

3. Create a project on Vercel:
```bash
npm install -g vercel
vercel login
vercel link
vercel
```

4. Add environment variables in the Vercel dashboard:
   - `DATABASE_URL`
   - `NEXTAUTH_URL` and `NEXTAUTH_SECRET`
   - `AI_PROVIDER` and at least one provider key (e.g. `GROQ_API_KEY`)

5. Run migrations on production:
```bash
vercel env pull .env.production
npx prisma migrate deploy
```

6. Deploy:
```bash
vercel --prod
```

## Configuration

### Colours
All of them are in `palette.ts`: once for the light, and what is different in the dark. `e2e/theme.spec.ts` measures on every page whether what is written can be read.

### Languages
Texts are written in English in the code, as `t("Settings")`, and in Indonesian in `src/lib/i18n/indonesian.ts`. A test names what is missing there.

### AI Provider & Model
Set the default provider and keys in `.env` (see [AI Providers](#ai-providers)). The provider registry — base URLs, default models, and `*_MODEL` overrides — lives in `src/lib/aiProviders.ts`.

## Troubleshooting

### Database Connection Issues
- Ensure PostgreSQL is running
- Check `DATABASE_URL` is correct and the database exists
- Verify database credentials, then re-run `npx prisma migrate deploy`

### AI Insights / Assistant Not Working
- Verify a provider key is set (e.g. `GROQ_API_KEY`) and `AI_PROVIDER` matches a configured provider
- On the Settings page, only providers with a configured key are selectable
- Check the key has sufficient balance/quota. On the free plan of Groq a model takes 10 questions and 8,000 tokens a minute, and 100 questions a day. The assistant is made to fit in that, and says for how long it has to wait when it does not
- If a specific provider errors, try overriding its `*_MODEL` (default model ids can drift over time)
- Check the server console for errors

### NextAuth Issues
- Clear browser cookies
- Verify `NEXTAUTH_URL` and `NEXTAUTH_SECRET` are set
- Check the NextAuth configuration in `src/lib/auth.ts`

## Contributing

Contributions are welcome! Please feel free to submit a Pull Request.

## License

MIT License — feel free to use this project for personal or commercial purposes.

## Acknowledgments

- Built with [Next.js](https://nextjs.org/)
- Inspired by [TickTick](https://ticktick.com/) and modern productivity tools
- Pomodoro Technique by Francesco Cirillo
