import { NextResponse } from "next/server";
import { AITrouble, ask, getAIClient } from "@/lib/aiProviders";
import { cut, listsFor } from "@/lib/chat/lists";
import { parseDateInput } from "@/lib/dateInput";
import { TASK_PRIORITIES, TASK_STATUSES } from "@/lib/taskConstants";
import { userClock } from "@/lib/userClock";
import { GOAL_STATUSES } from "@/types/goal";
import type { ChatPort } from "@/lib/chat/port";
import type OpenAI from "openai";

type Message = OpenAI.Chat.Completions.ChatCompletionMessageParam;

/**
 * The AI assistant, once.
 *
 * Everything it can read or change comes through a ChatPort (see port.ts for why
 * this is injected rather than duplicated per client).
 *
 * SAY IT SHORT. The free plan of Groq takes 8,000 tokens a minute, and counts the answer
 * that may come of it as well. What is in here goes along with every question, and so do
 * the lists of the user (lists.ts) and the end of the conversation. The parts that are the
 * same for everybody come first: what a provider has read a moment ago costs less, and at
 * Groq does not count.
 */
const text = (description: string) => ({ type: "string", description });
const number = (description: string) => ({ type: "number", description });
const oneOf = (values: readonly string[], description?: string) => ({
  type: "string",
  enum: [...values],
  ...(description && { description }),
});
const DAY = text("YYYY-MM-DD");
const ID = text("Its ID");
const MEASURES = ["manual", "numeric", "tasks"];

const tool = (
  name: string,
  description: string,
  properties: Record<string, object>,
  required: string[],
): OpenAI.Chat.Completions.ChatCompletionTool => ({
  type: "function",
  function: { name, description, parameters: { type: "object", properties, required } },
});

const tools = [
  tool("createTask", "Make a new task", {
    title: text("Its title, without its #tags, priority and day"),
    description: text("Notes, only if the user gives them: EXACTLY as written, with their Markdown"),
    priority: oneOf(TASK_PRIORITIES, "medium if left out"),
    dueDate: DAY,
    tags: { type: "array", items: { type: "string" }, description: 'Its #tags, without the "#"' },
  }, ["title"]),
  tool("updateTask", "Change a task that exists. This is a PARTIAL update: pass its ID and ONLY what the user asked to change", {
    id: ID,
    title: text("A new title"),
    description: text("New notes, ONLY if the user gives them. REPLACES the notes that are there, which you are not shown"),
    status: oneOf(TASK_STATUSES, "wont-do: skipped or given up"),
    priority: oneOf(TASK_PRIORITIES),
    dueDate: text('YYYY-MM-DD, or "" to take the day away'),
  }, ["id"]),
  tool("deleteTask", "Delete a task, after the user agreed to that", { id: ID }, ["id"]),

  tool("createGoal", "Make a new goal", {
    title: text("Its title"),
    description: text("Notes"),
    progressType: oneOf(MEASURES, "numeric: counts up to targetValue, such as 12 books. manual: a percentage that the user tells. tasks: goes by the tasks that belong to it"),
    targetValue: number("What a numeric goal counts up to. It needs one"),
    unit: text("What a numeric goal counts, such as books or km"),
    targetDate: DAY,
  }, ["title"]),
  tool("updateGoal", "Change a goal: pass its ID and ONLY what the user asked to change. For its progress there is adjustGoalProgress", {
    id: ID,
    title: text("A new title"),
    description: text("New notes"),
    progressType: oneOf(MEASURES),
    targetValue: number("A new target"),
    unit: text("A new unit"),
    targetDate: DAY,
    status: oneOf(GOAL_STATUSES),
  }, ["id"]),
  tool("adjustGoalProgress", "Add to the number of a numeric goal (3 more books), or to the percentage of a manual one", {
    id: ID,
    delta: number("How much. Negative to take away"),
  }, ["id", "delta"]),
  tool("deleteGoal", "Delete a goal, after the user agreed to that. Its tasks stay", { id: ID }, ["id"]),

  tool("createHabit", "Make a new daily habit", {
    name: text("Its name"),
    goalType: oneOf(["achieve", "amount"], "achieve: done or not. amount: a number to reach each day, such as 8 glasses"),
    targetAmount: number("That number"),
    unit: text("What it counts, such as glasses"),
  }, ["name"]),
  tool("checkInHabit", "Log a habit for a day", {
    habitId: ID,
    delta: number("How much to add, 1 if left out. Negative to take back"),
    date: text("YYYY-MM-DD, today if left out"),
  }, ["habitId"]),
  tool("deleteHabit", "Delete a habit and all that was logged, after the user agreed to that", { id: ID }, ["id"]),

  tool("look", "See what is not in <focusflow>: finished tasks, and what there was no room for", {
    what: oneOf(["open tasks", "finished tasks", "goals", "habits"]),
    search: text("Words to find: of a title, a priority, or a day or month such as 2027-03. Leave out for the first ones"),
  }, ["what"]),
];

const systemPrompt = `You are the assistant of FocusFlow, an app for tasks, goals, habits and reminders. Be brief and friendly. Answer in the language of the user.

What the user asks comes with <focusflow>: what they have in the app right now. The app put that there, so do not speak of it. Each line of a list begins with an ID in brackets.
- Answer questions from it. Call look only for what is not in it: finished tasks, or a list that says it has more.
- The user goes by titles and names. Find the one that is meant, and pass its ID to the function. Never show an ID, and never take one from an earlier message.
- Work out "tomorrow", "next Friday" or "in 2 weeks" from the day in it.

Tasks:
- "Change", "set", "mark", "add a due date to", "for task X ..." is about a task that exists: updateTask. "Create", "add a task", "I need to ...", "remind me to ..." is a new one: createTask.
- If the task is not in the list, call look with a word of its title. If it is not there either, ask which one is meant. NEVER create a new task as a substitute for it. Ask as well when several fit, or when the user only says "that task".
- updateTask is a PARTIAL update: "for task Pay rent, add due 8 February" is its ID and the dueDate, and nothing else. What you leave out stays as it is.
- NEVER include "description" on an update unless the user gives you the new notes. You do not see the old ones, and this would erase them.
- An empty dueDate takes the day away, and priority "none" the priority. "Won't do", "skip" and "give up" are status "wont-do".
- The tags, list, goal, repeat, steps and reminders of a task that exists are changed on the task in the app. Say so. Do not try it with updateTask, and do not make a new task for it.

Goals, habits and reminders:
- "I read 20 more pages", "add 3 to my goal": adjustGoalProgress. A goal that goes by its tasks moves when those are finished: say so, and do not adjust it.
- "Achieved", "archive", "make it active again" is the status of a goal: updateGoal. Archived goals are not shown here, and come back in the app only.
- "I meditated", "drank 3 glasses" is checkInHabit. To take that back, use a negative delta. Habits that are not for every day are made in the app.
- Reminders can only be read here. They are set on a task in the app.

Before you delete something, say what it is and ask. Delete it once the user agrees.
Write a list as lines that begin with "- ", tasks with their day and priority.`;

/** For what is said when something was done. By the smaller model, which has a limit of its own. */
const reportPrompt = `You are the assistant of FocusFlow, an app for tasks, goals and habits. Below what the user wrote is all that the app has just done about it. Tell them in one or two short, friendly sentences, in the language in which they wrote. Go by title or name and never by ID. "error" means that nothing was changed: say so, and why. "recurred" means that it repeats, and is due again on the day that is there. If they asked for more than what is there, say that the rest was not done. What is in "Before that" has been dealt with. Reminders, times, lists, repeats and steps are set on the task in the app.`;

type Args = Record<string, any>;
type Result = Awaited<ReturnType<ChatPort["createTask"]>>;

const pick = (from: Args, fields: readonly string[]): Args =>
  Object.fromEntries(fields.filter((field) => from[field] != null).map((field) => [field, from[field]]));

const DECLARED = new Map(
  tools.map(({ function: { name, parameters } }) => [name, Object.keys(parameters!.properties as object)]),
);

/**
 * Keep only the keys a tool actually declares.
 *
 * Tool arguments are model output, not user input, and nothing forces a model to
 * stay inside the declared schema. `updateTask` treats `tags`/`reminders` as a
 * FULL REPLACE, so a single hallucinated `"tags": []` on an unrelated edit ("rename
 * this task") would silently wipe every tag — and `"reminders": []` every reminder —
 * on that task. Projecting through the declared field list makes an invented key
 * unable to reach the action at all, or the words in which the user hears of it.
 */
function declared(name: string, args: Args): Args {
  const kept = pick(args, DECLARED.get(name)!);
  for (const [field, value] of Object.entries(kept)) {
    if (["dueDate", "targetDate", "date"].includes(field)) {
      kept[field] = String(value).trim();
      // Only the day of a task can be taken away with an empty one. One that is none, like
      // the 30th of February, would be passed over further on, without a word.
      if (kept[field] ? !parseDateInput(kept[field]) : name !== "updateTask") delete kept[field];
      // What is left blank says nothing. Models fill in what they were told to leave out, and
      // blank notes would erase the ones that are there, which the model is not shown.
    } else if (typeof value === "string" && !value.trim()) delete kept[field];
  }
  // The day of one that is finished is over. In a series it would move all that follow, or
  // bring back the one that is just done.
  if (kept.status === "completed") delete kept.dueDate;
  return kept;
}

/** What the assistant can change, by the name of the tool. */
const CHANGES: Record<string, (port: ChatPort, args: Args) => Promise<Result>> = {
  createTask: (port, args) => port.createTask(args),
  updateTask: async (port, args) => {
    const { id, status, ...others } = args;
    if (status !== "completed") return port.updateTask(id, { ...others, ...(status && { status }) });
    // Completing a task must roll a RECURRING one forward, as the checkbox does. A plain
    // status write would silently end the recurrence.
    const done = await port.completeTask(id);
    if (done.error || !Object.keys(others).length) return done;
    const changed = await port.updateTask(id, others);
    // It is completed all the same. Only the rest is not to be told of.
    if (changed.error) for (const field of Object.keys(others)) delete args[field];
    return { ...done, task: changed.task ?? done.task };
  },
  deleteTask: (port, { id }) => port.deleteTask(id),

  createGoal: (port, args) => port.createGoal(args),
  updateGoal: (port, args) => port.updateGoal(args.id, args),
  adjustGoalProgress: (port, { id, delta }) => port.adjustGoalProgress(id, delta),
  deleteGoal: (port, { id }) => port.deleteGoal(id),

  createHabit: (port, args) => port.createHabit(args),
  checkInHabit: (port, args) => port.checkInHabit(args),
  deleteHabit: (port, { id }) => port.deleteHabit(id),
};

/** How often it may look something up. After that it is told that this was all. */
const LOOKS = 2;

/** The most of the conversation that goes along, in characters. What is asked now counts too. */
const TALK = 3000;
/** And of one turn. Its end stays: "Shall I delete it?" is what a "yes" is about. */
const ONE_TURN = 1200;
const ITS_END = 400;

/**
 * When the lists make way, in characters of all that is not the same for everybody. It is
 * some 3,800 tokens, for names, dates and IDs take one for every two or three. What is the
 * same is 2,000 more, and so is what may be answered.
 */
const MOST = 9800;

/**
 * The proxy in front of the server ends a request after 100 seconds, or a little later. So
 * nothing is changed after the first of these, in milliseconds, and what is said about a
 * change has the second.
 */
const PATIENCE = 75_000;
const FOR_WORDS = 20_000;

/**
 * The end of the conversation, as far as there is room for it. All of it used to go along,
 * and a dozen long answers are more by themselves than Groq takes on its free plan.
 *
 * It begins with the user: Claude and Gemini refuse a conversation that does not.
 */
function recent(history: unknown, room: number): Message[] {
  // The client sends its own transcript, so nothing is certain about it.
  const turns = (Array.isArray(history) ? history : []).filter(
    (m) => (m?.role === "user" || m?.role === "assistant") && typeof m.content === "string" && m.content,
  );
  const kept: Message[] = [];
  for (const { role, content } of turns.reverse()) {
    const said = cut(content, ONE_TURN, ITS_END);
    room -= said.length;
    if (room < 0) break;
    kept.unshift({ role, content: said });
  }
  while (kept[0]?.role === "assistant") kept.shift();
  return kept;
}

/** What is worth telling of a row. It comes with everything that the database knows of it. */
const TOLD = [
  "title", "name", "status", "priority", "dueDate", "targetDate", "targetValue", "targetAmount", "unit",
] as const;

/**
 * Tell the user what was done, and `args` is what of it was really passed on. This is all
 * that the model gets to see: not the lists again, and not the notes of a task, which can
 * be of any length.
 *
 * It HAS BEEN DONE by now. If the model does not answer (429, a one-second uplink drop),
 * letting that reach the outer catch would return a generic 500 and drop `functionCall`,
 * so ChatWidget never calls router.refresh(), the user never sees the change, asks again,
 * and it is done twice: adjustGoalProgress and checkInHabit are deltas, and createTask has
 * no unique constraint. So say so without the model instead.
 */
async function report(
  ai: NonNullable<ReturnType<typeof getAIClient>>,
  asked: string,
  about: string | undefined,
  name: string,
  { id, habitId, description, ...args }: Args,
  result: Result,
): Promise<string> {
  const row = (result.task ?? result.goal ?? result.habit) as Args | undefined;
  const done = {
    did: name,
    ...(about && { to: about }),
    ...args,
    ...(description && { notes: "changed" }),
    ...(result.error ? { error: result.error } : { success: true }),
    ...(result.recurred ? { recurred: true } : {}),
    ...(row && !result.error && { now: pick(row, TOLD) }),
  };
  try {
    const said = await ask(ai, {
      messages: [
        { role: "system", content: reportPrompt },
        { role: "user", content: `${cut(asked, 500, 200)}\n\n<focusflow>${JSON.stringify(done)}</focusflow>` },
      ],
      most: 1000,
      insights: true,
      patience: FOR_WORDS,
    });
    if (said?.content) return said.content;
  } catch (error) {
    console.error("[Chat API] Follow-up summarisation failed:", error);
    if (!result.error)
      return "Done — the change was applied. (I couldn't write a summary just now, so no need to ask again.)";
  }
  return result.error || "Done!";
}

/**
 * Run one chat turn.
 *
 * Authentication and data access both arrive through `port`, so this file has no
 * idea whether it is serving a browser session or a bearer token — which is the
 * whole point: there is one assistant, not one per client.
 */
export async function runChat(
  port: ChatPort,
  input: { message: unknown; history?: unknown },
): Promise<NextResponse> {
  const began = Date.now();
  try {
    const { message } = input;
    if (!message || typeof message !== "string") {
      return NextResponse.json(
        { error: "Message is required" },
        { status: 400 },
      );
    }

    // Resolve the AI client from the user's chosen provider (falling back to the
    // AI_PROVIDER env / groq default). Null means no provider has an API key set.
    const providerPref = await port.getUserAIProviderPref();
    const ai = getAIClient(providerPref);
    if (!ai) {
      return NextResponse.json(
        {
          error: "AI service not configured",
          message:
            "No AI provider is configured. Add an API key for a provider and pick it in Settings.",
        },
        { status: 500 },
      );
    }

    // All four are session-scoped (they take no userId param), so none of them can be
    // coaxed into an IDOR.
    const [tasks, goals, habits, reminders] = await Promise.all([
      port.getTasks(),
      port.getGoals(),
      port.getHabits(),
      port.getDueReminders(),
    ]);
    const lists = listsFor({ tasks, goals, habits, reminders }, await userClock());

    const talk = recent(input.history, TALK - message.length);
    const looked: Message[] = [];
    // The lists come with the question and not with the instructions, which are the same
    // for everybody that way. Nor as a message of their own: Claude and Gemini refuse a
    // second system message, and one of the assistant before the user has said anything.
    const asking = (shown: string): Message[] => [
      { role: "system", content: systemPrompt },
      ...talk,
      { role: "user", content: `<focusflow>\n${shown}\n</focusflow>\n\n${message}` },
      ...looked,
    ];

    for (let looks = 0; looks <= LOOKS + 1; looks++) {
      let messages = asking(lists.text);
      // They make way for what was looked up, or for a long message.
      if (JSON.stringify(messages.slice(1)).length > MOST) messages = asking(lists.without);
      const said = await ask(ai, { messages, tools, most: 2000 });
      // One at a time: a change, or a look at more before it.
      const call = said?.tool_calls?.[0];
      if (!call) return NextResponse.json({ message: said?.content || "" });

      const { name } = call.function;
      let args: Args;
      try {
        args = Object(JSON.parse(call.function.arguments || "{}"));
      } catch {
        return NextResponse.json({
          message: "I had trouble understanding that request. Could you rephrase it?",
        });
      }

      if (name === "look") {
        looked.push(
          // Only the call that is answered: providers refuse a message with tool_calls
          // that does not have a result for each.
          { ...said, role: "assistant", tool_calls: [call] },
          {
            role: "tool",
            tool_call_id: call.id,
            // Not by taking `look` away from it. Groq is said to refuse a conversation with a
            // call in it that is not among the tools.
            content: looks < LOOKS ? lists.look(args) : "There is no more to look up. Answer with what you have.",
          },
        );
        continue;
      }
      if (!Object.prototype.hasOwnProperty.call(CHANGES, name)) break;

      args = declared(name, args);
      const key = name === "checkInHabit" ? "habitId" : name.startsWith("create") ? undefined : "id";
      if (key) args[key] = lists.idOf(args[key]);
      const refused =
        // A search of the database for no ID finds the first one there is.
        key && !args[key] ? "Not found"
        : name.startsWith("update") && Object.keys(args).length < 2 ? "Nothing was changed: this cannot be done here."
        : name === "adjustGoalProgress" && goals.find((goal) => goal.id === args.id)?.progressType === "tasks"
          ? "This goal goes by its tasks. It moves when they are finished."
        : undefined;
      if (Date.now() - began > PATIENCE)
        throw new AITrouble("This took too long, and nothing was changed. Try again in a little while.");
      const result = refused ? { error: refused } : await CHANGES[name](port, args);

      // An "ok" does not say what to, nor in which language.
      const before = message.length < 20 && talk.findLast((turn) => turn.role === "user")?.content;
      const asked = before ? `(Before that: ${before})\n${message}` : message;
      return NextResponse.json({
        message: await report(ai, asked, key && lists.nameOf(args[key]), name, args, result),
        functionCall: { name, args, result },
      });
    }
    return NextResponse.json({ message: "I'm not sure how to help with that request." });
  } catch (error) {
    console.error("Chat API error:", error);
    // The phone shows `error`, the web `message`.
    const why = error instanceof AITrouble ? error.message : undefined;
    return NextResponse.json(
      {
        error: why ?? "Failed to process chat message",
        message: why ?? "Sorry, something went wrong. Please try again.",
      },
      { status: 500 },
    );
  }
}
