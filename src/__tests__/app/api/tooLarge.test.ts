/**
 * @jest-environment node
 */
import { POST as askAssistant } from "@/app/api/chat/route"
import { POST as quickAdd } from "@/app/api/ai/quick-add/route"
import { POST as subtasks } from "@/app/api/ai/subtasks/route"
import { POST as taskEdit } from "@/app/api/ai/task-edit/route"
import { auth } from "@/lib/auth"

jest.mock("next/server", () => ({
  NextResponse: { json: (body: unknown, init?: { status?: number }) => ({ status: init?.status ?? 200, json: async () => body }) },
}))

/** A conversation that never ends, say. */
const endless = () =>
  ({
    headers: new Headers(),
    body: new ReadableStream({ pull: (to) => to.enqueue(new Uint8Array(256 * 1024).fill(97)) }),
  }) as unknown as Parameters<typeof askAssistant>[0]

it.each([
  ["the assistant", askAssistant],
  ["quick add", quickAdd],
  ["the steps of a task", subtasks],
  ["changing a task in words", taskEdit],
])("%s says of what is too large that it is, and not that it is broken", async (_, post) => {
  ;(auth as jest.Mock).mockResolvedValue({ user: { id: "u1" } })
  const answer = await post(endless())
  expect([answer.status, (await answer.json()).error]).toEqual([413, "That is too much at once."])
})

it("has the assistant say so in the chat, which shows the message", async () => {
  ;(auth as jest.Mock).mockResolvedValue({ user: { id: "u1" } })
  expect((await (await askAssistant(endless())).json()).message).toBe("That is too much at once.")
})
