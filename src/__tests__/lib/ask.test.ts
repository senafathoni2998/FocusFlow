/**
 * What the providers are asked, and what is said when one of them refuses.
 *
 * The rules are those of their own documentation, read on 2026-12-30. Nobody can call
 * them from here: when one of them changes a rule, these tests stay green.
 */
const mockCreate = jest.fn()
jest.mock("openai", () => ({
  __esModule: true,
  default: jest.fn(() => ({ chat: { completions: { create: (...a: unknown[]) => mockCreate(...a) } } })),
}))

import { AI_PROVIDER_IDS, AITrouble, ask, getAIClient, type AIProviderId } from "@/lib/aiProviders"
import { translator } from "@/lib/i18n"

const KEYS = ["GROQ", "OPENAI", "ANTHROPIC", "DEEPSEEK", "GEMINI"]
const tool = { type: "function" as const, function: { name: "suggestSubtasks", parameters: {} } }
const messages = [{ role: "user" as const, content: "Plan a trip" }]

const originalEnv = process.env
beforeEach(() => {
  mockCreate.mockReset().mockResolvedValue({ choices: [{ message: { role: "assistant", content: "Hi" } }] })
  process.env = { ...originalEnv }
  for (const key of KEYS) {
    for (const end of ["MODEL", "INSIGHTS_MODEL"]) delete process.env[`${key}_${end}`]
    process.env[`${key}_API_KEY`] = "k"
  }
})
afterEach(() => {
  process.env = originalEnv
})

const askedOf = async (id: AIProviderId, question = {}) => {
  await ask(getAIClient(id)!, { messages, most: 900, ...question })
  return mockCreate.mock.calls.at(-1)![0]
}

describe("what is asked", () => {
  it("is the question, the model and a limit, and nothing that new models refuse", async () => {
    for (const id of AI_PROVIDER_IDS) {
      const asked = await askedOf(id)
      expect(asked.messages).toBe(messages)
      expect(asked.max_tokens ?? asked.max_completion_tokens).toBe(900)
      // Claude, and OpenAI when it thinks, answer 400 to any but their own.
      expect(asked).not.toHaveProperty("temperature")
      expect(asked).not.toHaveProperty("tools")
      expect(asked).not.toHaveProperty("tool_choice")
    }
  })

  it("lets the model choose among the tools, or names the one it has to call", async () => {
    expect((await askedOf("groq", { tools: [tool] })).tool_choice).toBe("auto")
    expect((await askedOf("groq", { tools: [tool], must: "suggestSubtasks" })).tool_choice).toEqual({
      type: "function",
      function: { name: "suggestSubtasks" },
    })
  })

  it("Groq: thinks as little as it can, and keeps that to itself", async () => {
    expect(await askedOf("groq")).toEqual({
      model: "openai/gpt-oss-120b",
      messages,
      max_completion_tokens: 900,
      reasoning_effort: "low",
      include_reasoning: false,
    })
  })

  it("OpenAI: takes tools on this endpoint only when it does not think", async () => {
    expect(await askedOf("openai")).toEqual({
      model: "gpt-6-luna",
      messages,
      max_completion_tokens: 900,
      reasoning_effort: "none",
    })
  })

  it("Claude: nothing besides, for it ignores or refuses the rest", async () => {
    expect(await askedOf("anthropic")).toEqual({ model: "claude-haiku-5-5", messages, max_tokens: 900 })
  })

  it("DeepSeek: refuses a tool it has to call while it thinks", async () => {
    expect(await askedOf("deepseek")).toEqual({
      model: "deepseek-flash",
      messages,
      max_tokens: 900,
      reasoning_effort: "none",
    })
  })

  it("Gemini: cannot stop thinking, only think little", async () => {
    expect(await askedOf("gemini")).toEqual({
      model: "gemini-3.6-flash",
      messages,
      max_tokens: 900,
      reasoning_effort: "minimal",
    })
  })

  it("leaves out what only the usual model knows when another one is set on the server", async () => {
    process.env.GROQ_MODEL = "qwen/qwen3.8-27b"
    expect(await askedOf("groq")).toEqual({ model: "qwen/qwen3.8-27b", messages, max_completion_tokens: 900 })
  })

  it("waits only so long for what can be done without, and does not try again", async () => {
    await askedOf("groq", { patience: 20_000 })
    expect(mockCreate.mock.calls[0][1]).toEqual({ signal: expect.any(AbortSignal), maxRetries: 0 })
    await askedOf("groq")
    expect(mockCreate.mock.calls[1][1]).toBeUndefined()
  })

  it("asks the smaller model for the insights", async () => {
    await ask(getAIClient("groq")!, { messages, most: 900, insights: true })
    expect(mockCreate.mock.calls[0][0].model).toBe("openai/gpt-oss-20b")
  })
})

it("gives back what the model said", async () => {
  expect(await ask(getAIClient("groq")!, { messages, most: 900 })).toEqual({ role: "assistant", content: "Hi" })
  mockCreate.mockResolvedValue({ choices: [] })
  expect(await ask(getAIClient("groq")!, { messages, most: 900 })).toBeUndefined()
})

describe("when it goes wrong", () => {
  const saidOf = async (error: object, id: AIProviderId = "groq") => {
    mockCreate.mockRejectedValue(Object.assign(new Error(), error))
    return ask(getAIClient(id)!, { messages, most: 900 }).then(
      () => { throw new Error("no error") },
      (e: Error) => e,
    )
  }
  const GONE = "Groq no longer offers the model openai/gpt-oss-120b. Pick another provider in Settings, or set GROQ_MODEL on the server."

  it("says so when the model is gone, whatever the provider calls that", async () => {
    for (const error of [
      { status: 404, code: "model_not_found", message: "404 The model does not exist" },
      { status: 400, code: "model_decommissioned", message: "400 The model has been decommissioned" },
      { status: 404, message: '404 [{"error":{"code":404,"status":"NOT_FOUND"}}]' },
      { status: 400, code: "invalid_request_error", message: "400 Model Not Exist" },
    ]) {
      const e = await saidOf(error)
      expect(e).toBeInstanceOf(AITrouble)
      expect(e.message).toBe(GONE)
    }
  })

  it("names the setting of the model that was asked", async () => {
    mockCreate.mockRejectedValue(Object.assign(new Error(), { status: 404 }))
    await expect(ask(getAIClient("anthropic")!, { messages, most: 9, insights: true })).rejects.toThrow("Claude no longer offers the model claude-haiku-5-5. Pick another provider in Settings, or set ANTHROPIC_INSIGHTS_MODEL on the server.")
  })

  it("says so when there were too many questions, the key is refused or nobody answers", async () => {
    expect((await saidOf({ status: 429, message: "429 Rate limit reached" })).message).toBe("Groq takes no more questions for now. Try again in a little while.")
    expect((await saidOf({ status: 401, message: "401 Invalid API Key" })).message).toBe("Groq does not accept the key on the server.")
    expect((await saidOf({ message: "Connection error." })).message).toBe("Groq does not answer. Try again in a little while.")
    expect((await saidOf({ message: "Request timed out." })).message).toBe("Groq does not answer. Try again in a little while.")
  })

  it("says for how long, when that is longer than anybody waits", async () => {
    const refused = (wait: string) => saidOf({ status: 429, code: "rate_limit_exceeded", message: "429 on requests per day (RPD)", headers: { "retry-after": wait } })
    expect((await refused("1723.5")).message).toBe("Groq takes no more questions for the next 29 minutes.")
    expect((await refused("61")).message).toBe("Groq takes no more questions for the next 2 minutes.")
    for (const soon of ["7", "60", "soon"])
      expect((await refused(soon)).message).toBe("Groq takes no more questions for now. Try again in a little while.")
  })

  it("says so when there is too much in one question", async () => {
    const LONG = "This is too long for Groq. Make it shorter, or pick another provider in Settings."
    // Groq, when one request is more than may be sent in a minute. It is no use to try that again.
    expect((await saidOf({ status: 413, code: "rate_limit_exceeded", message: "413 Request too large for model `openai/gpt-oss-120b` on tokens per minute (TPM): Limit 8000, Requested 8102" })).message).toBe(LONG)
    expect((await saidOf({ status: 400, code: "context_length_exceeded", message: "400 This model's maximum context length is" })).message).toBe(LONG)
  })

  it("leaves everything else as it is, for the log", async () => {
    for (const error of [{ status: 400, message: "400 max_tokens is too large for this model" }, { status: 500, message: "500 Internal" }, { message: "x is not a function" }]) {
      const e = await saidOf(error)
      expect(e).not.toBeInstanceOf(AITrouble)
      expect(e.message).toBe(error.message)
    }
  })

  it("is understood in Indonesian as well", async () => {
    const { said } = translator("id")
    expect(said(GONE)).toBe("Groq tidak lagi menyediakan model openai/gpt-oss-120b. Pilih penyedia lain di Pengaturan, atau isi GROQ_MODEL di server.")
    for (const status of [429, 401, 413]) {
      const { message } = await saidOf({ status })
      expect(said(message)).not.toBe(message)
    }
    expect(said((await saidOf({ status: 429, headers: { "retry-after": "1740" } })).message)).toBe("Groq tidak menerima pertanyaan lagi selama 29 menit ke depan.")
    const { message } = await saidOf({ message: "Connection error." })
    expect(said(message)).not.toBe(message)
  })
})
