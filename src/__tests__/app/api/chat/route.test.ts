/**
 * Unit tests for src/app/api/chat/route.ts
 *
 * Tests cover:
 * - Authentication requirements
 * - Message validation
 * - API key configuration
 * - Function calling, and what is looked up before it
 * - How much goes along with a question
 * - Error handling
 * - Response format
 * - Chat history handling
 */

// Mock next/server - must be first due to hoisting
jest.mock("next/server", () => ({
  NextRequest: class NextRequest {
    constructor(url, init) {
      this.url = url
      this.method = init?.method || 'GET'
      this.headers = new Headers(init?.headers || {})
      this.body = init?.body
      this._bodyUsed = false
    }

    async json() {
      if (this._bodyUsed) {
        throw new TypeError('body used already')
      }
      this._bodyUsed = true
      if (typeof this.body === 'string') {
        return JSON.parse(this.body)
      }
      return this.body
    }
  },

  NextResponse: {
    json: (data: any, init?: { status?: number }) =>
      new Response(JSON.stringify(data), {
        status: init?.status || 200,
        headers: { "content-type": "application/json" },
      }),
  },
}))

// Mock OpenAI - inline to avoid hoisting issues
const mockChatCreate = jest.fn()
jest.mock("openai", () => {
  const mockOpenai = {
    chat: {
      completions: {
        create: (...args: any[]) => mockChatCreate(...args),
      },
    },
  }
  return {
    __esModule: true,
    default: jest.fn(() => mockOpenai),
  }
})

// Mock task actions - inline to avoid hoisting issues
const mockCreateTask = jest.fn()
const mockUpdateTask = jest.fn()
const mockCompleteTask = jest.fn()
const mockDeleteTask = jest.fn()
const mockGetTasks = jest.fn()

jest.mock("@/app/actions/tasks", () => ({
  createTask: (...args: any[]) => mockCreateTask(...args),
  updateTask: (...args: any[]) => mockUpdateTask(...args),
  completeTask: (...args: any[]) => mockCompleteTask(...args),
  deleteTask: (...args: any[]) => mockDeleteTask(...args),
  getTasks: (...args: any[]) => mockGetTasks(...args),
}))

// Mock goal actions (they pull prisma/next-cache, so must be mocked)
const mockGetGoals = jest.fn()
const mockCreateGoal = jest.fn()
const mockUpdateGoal = jest.fn()
const mockAdjustGoalProgress = jest.fn()
const mockDeleteGoal = jest.fn()
jest.mock("@/app/actions/goals", () => ({
  getGoals: (...args: any[]) => mockGetGoals(...args),
  createGoal: (...args: any[]) => mockCreateGoal(...args),
  updateGoal: (...args: any[]) => mockUpdateGoal(...args),
  adjustGoalProgress: (...args: any[]) => mockAdjustGoalProgress(...args),
  deleteGoal: (...args: any[]) => mockDeleteGoal(...args),
}))

// Mock habit actions
const mockGetHabits = jest.fn()
const mockCreateHabit = jest.fn()
const mockCheckInHabit = jest.fn()
const mockDeleteHabit = jest.fn()
jest.mock("@/app/actions/habits", () => ({
  getHabits: (...args: any[]) => mockGetHabits(...args),
  createHabit: (...args: any[]) => mockCreateHabit(...args),
  checkInHabit: (...args: any[]) => mockCheckInHabit(...args),
  deleteHabit: (...args: any[]) => mockDeleteHabit(...args),
}))

// Mock reminder actions
const mockGetDueReminders = jest.fn()
jest.mock("@/app/actions/reminders", () => ({
  getDueReminders: (...args: any[]) => mockGetDueReminders(...args),
}))

// Mock settings (provider preference lookup). Null => resolve via env/groq default.
const mockGetUserAIProviderPref = jest.fn()
jest.mock("@/app/actions/settings", () => ({
  getUserAIProviderPref: (...args: any[]) => mockGetUserAIProviderPref(...args),
}))

// Mock auth
const mockAuth = jest.fn()
jest.mock("@/lib/auth", () => ({
  auth: (...args: any[]) => mockAuth(...args),
}))

// Import route after mocks are set up
import { POST } from "@/app/api/chat/route"
// Source of truth for the task enums — the tool schema must stay in sync with it.
import { TASK_STATUSES, TASK_PRIORITIES } from "@/lib/taskConstants"

// Helper to create a mock request
const createRequest = async (body: any): Promise<any> => {
  return {
    json: async () => body,
  }
}

// The model calls one function after the other, and then says something.
const calling = (name: string, args: object = {}) => ({
  choices: [{
    message: { content: null, tool_calls: [{ id: "call_1", type: "function", function: { name, arguments: JSON.stringify(args) } }] },
  }],
})
const saying = (content: string) => ({ choices: [{ message: { content } }] })
const mockFunctionCall = (name: string, args: object, finalMessage = "Done!") => {
  mockChatCreate.mockResolvedValueOnce(calling(name, args)).mockResolvedValueOnce(saying(finalMessage))
}

/** The nth request to the provider. */
const request = (n: number) => mockChatCreate.mock.calls[n][0]
/** What the user is asking, with the lists that go along. */
const question = (n = 0) => request(n).messages.at(-1).content as string
/** What the model was told that was done. */
const reported = () => JSON.parse(/<focusflow>(.*)<\/focusflow>$/.exec(question(1))![1])

describe("Chat API Route", () => {
  beforeEach(() => {
    jest.clearAllMocks()
    // Also what a test before this one had it answer once and did not ask for.
    mockChatCreate.mockReset()
    // Deterministic provider resolution: groq is the only configured provider, so
    // clear any other provider env that the real .env / shell might have set.
    for (const k of [
      "OPENAI_API_KEY",
      "ANTHROPIC_API_KEY",
      "DEEPSEEK_API_KEY",
      "GEMINI_API_KEY",
      "AI_PROVIDER",
      "GROQ_MODEL",
      "OPENAI_MODEL",
    ]) {
      delete process.env[k]
    }
    process.env.GROQ_API_KEY = "test-api-key"
    // The route fetches all four pillars for context on every request — default
    // the new pillar getters so the Promise.all always resolves cleanly.
    mockGetGoals.mockResolvedValue([])
    mockGetHabits.mockResolvedValue([])
    mockGetDueReminders.mockResolvedValue([])
    // No stored provider preference by default → resolves to the groq default.
    mockGetUserAIProviderPref.mockResolvedValue(null)
  })

  afterEach(() => {
    delete process.env.GROQ_API_KEY
  })

  describe("Authentication", () => {
    it("should return 401 when no session exists", async () => {
      mockAuth.mockResolvedValue(null)

      const request = await createRequest({
        message: "Hello",
      })

      const response = await POST(request)
      const data = await response.json()

      expect(response.status).toBe(401)
      expect(data.error).toBe("Unauthorized")
    })

    it("should return 401 when session has no user", async () => {
      mockAuth.mockResolvedValue({})

      const request = await createRequest({
        message: "Hello",
      })

      const response = await POST(request)
      const data = await response.json()

      expect(response.status).toBe(401)
      expect(data.error).toBe("Unauthorized")
    })

    it("should return 401 when session has no user.id", async () => {
      mockAuth.mockResolvedValue({
        user: { name: "Test User" },
      })

      const request = await createRequest({
        message: "Hello",
      })

      const response = await POST(request)
      const data = await response.json()

      expect(response.status).toBe(401)
      expect(data.error).toBe("Unauthorized")
    })

    it("should allow access with valid session", async () => {
      mockAuth.mockResolvedValue({
        user: { id: "user-123", name: "Test User" },
      })
      mockGetTasks.mockResolvedValue([])
      mockChatCreate.mockResolvedValue({
        choices: [{ message: { content: "Hello! How can I help you today?" } }],
      })

      const request = await createRequest({
        message: "Hello",
      })

      const response = await POST(request)
      const data = await response.json()

      expect(response.status).toBe(200)
      expect(data.message).toBe("Hello! How can I help you today?")
    })
  })

  describe("Message Validation", () => {
    beforeEach(() => {
      mockAuth.mockResolvedValue({
        user: { id: "user-123", name: "Test User" },
      })
    })

    it("should return 400 when message is missing", async () => {
      const request = await createRequest({})

      const response = await POST(request)
      const data = await response.json()

      expect(response.status).toBe(400)
      expect(data.error).toBe("Message is required")
    })

    it("should return 400 when message is not a string", async () => {
      const request = await createRequest({
        message: 123,
      })

      const response = await POST(request)
      const data = await response.json()

      expect(response.status).toBe(400)
      expect(data.error).toBe("Message is required")
    })

    it("should return 400 when message is empty string", async () => {
      const request = await createRequest({
        message: "",
      })

      const response = await POST(request)
      const data = await response.json()

      expect(response.status).toBe(400)
      expect(data.error).toBe("Message is required")
    })

    it("should accept empty history array", async () => {
      mockGetTasks.mockResolvedValue([])
      mockChatCreate.mockResolvedValue({
        choices: [{ message: { content: "Hello!" } }],
      })

      const request = await createRequest({
        message: "Hello",
        history: [],
      })

      const response = await POST(request)
      const data = await response.json()

      expect(response.status).toBe(200)
      expect(data.message).toBe("Hello!")
    })

    it("should accept history array with messages", async () => {
      mockGetTasks.mockResolvedValue([])
      mockChatCreate.mockResolvedValue({
        choices: [{ message: { content: "Hello again!" } }],
      })

      const request = await createRequest({
        message: "Hello again",
        history: [
          { role: "user", content: "Hi" },
          { role: "assistant", content: "Hello!" },
        ],
      })

      const response = await POST(request)

      expect(response.status).toBe(200)
      expect(mockChatCreate.mock.calls[0][0].messages.slice(1)).toEqual([
        { role: "user", content: "Hi" },
        { role: "assistant", content: "Hello!" },
        { role: "user", content: expect.stringMatching(/^<focusflow>[^]*<\/focusflow>\n\nHello again$/) },
      ])
    })
  })

  describe("API Configuration", () => {
    beforeEach(() => {
      mockAuth.mockResolvedValue({
        user: { id: "user-123", name: "Test User" },
      })
    })

    it("should return 500 when no AI provider is configured", async () => {
      // Clear every provider key so no provider resolves.
      for (const k of [
        "GROQ_API_KEY",
        "OPENAI_API_KEY",
        "ANTHROPIC_API_KEY",
        "DEEPSEEK_API_KEY",
        "GEMINI_API_KEY",
      ]) {
        delete process.env[k]
      }

      const request = await createRequest({
        message: "Hello",
      })

      const response = await POST(request)
      const data = await response.json()

      expect(response.status).toBe(500)
      expect(data.error).toBe("AI service not configured")
      expect(data.message).toContain("No AI provider is configured")
    })
  })

  describe("Function Calling - createTask", () => {
    beforeEach(() => {
      mockAuth.mockResolvedValue({
        user: { id: "user-123", name: "Test User" },
      })
      mockGetTasks.mockResolvedValue([])
    })

    it("should call createTask when AI requests it", async () => {
      const newTask = {
        id: "task-123",
        title: "New Task",
        description: "Test description",
        priority: "high",
      }

      mockChatCreate
        .mockResolvedValueOnce({
          choices: [{
            message: {
              content: null,
              tool_calls: [{ id: "call_1", type: "function", function: {
                name: "createTask",
                arguments: JSON.stringify({
                  title: "New Task",
                  description: "Test description",
                  priority: "high",
                }),
              } }],
            },
          }],
        })
        .mockResolvedValueOnce({
          choices: [{
            message: { content: "I've created the task 'New Task' for you." },
          }],
        })

      mockCreateTask.mockResolvedValue({ task: newTask })

      const request = await createRequest({
        message: "Create a task called New Task",
      })

      const response = await POST(request)
      const data = await response.json()

      expect(mockCreateTask).toHaveBeenCalledWith({
        title: "New Task",
        description: "Test description",
        priority: "high",
      })
      expect(data.functionCall?.name).toBe("createTask")
      expect(data.functionCall?.result?.task).toEqual(newTask)
      expect(data.message).toBe("I've created the task 'New Task' for you.")
    })

    it("should marshal a createTask tags array through to the action", async () => {
      const newTask = { id: "task-9", title: "Pay rent" }
      mockChatCreate
        .mockResolvedValueOnce({
          choices: [{
            message: {
              content: null,
              tool_calls: [{ id: "call_1", type: "function", function: {
                name: "createTask",
                arguments: JSON.stringify({ title: "Pay rent", tags: ["home", "bills"] }),
              } }],
            },
          }],
        })
        .mockResolvedValueOnce({
          choices: [{ message: { content: "Created 'Pay rent'." } }],
        })
      mockCreateTask.mockResolvedValue({ task: newTask })

      const response = await POST(await createRequest({ message: "add Pay rent #home #bills" }))
      await response.json()

      expect(mockCreateTask).toHaveBeenCalledWith({
        title: "Pay rent",
        tags: ["home", "bills"],
      })
    })

    it("should handle createTask errors gracefully", async () => {
      mockChatCreate
        .mockResolvedValueOnce({
          choices: [{
            message: {
              content: null,
              tool_calls: [{ id: "call_1", type: "function", function: {
                name: "createTask",
                arguments: JSON.stringify({ title: "New Task" }),
              } }],
            },
          }],
        })
        .mockResolvedValueOnce({
          choices: [{
            message: { content: "Sorry, there was an error creating the task." },
          }],
        })

      mockCreateTask.mockResolvedValue({
        error: "Failed to create task",
      })

      const request = await createRequest({
        message: "Create a task",
      })

      const response = await POST(request)
      const data = await response.json()

      expect(response.status).toBe(200)
      expect(data.functionCall?.name).toBe("createTask")
      expect(data.functionCall?.result?.error).toBe("Failed to create task")
    })
  })

  describe("Function Calling - updateTask", () => {
    beforeEach(() => {
      mockAuth.mockResolvedValue({
        user: { id: "user-123", name: "Test User" },
      })
      mockGetTasks.mockResolvedValue([
        {
          id: "task-123",
          title: "Existing Task",
          status: "todo",
          priority: "medium",
        },
      ])
    })

    it("should call updateTask when AI requests a non-completion change", async () => {
      const updatedTask = {
        id: "task-123",
        title: "Existing Task",
        status: "in-progress",
        priority: "high",
      }

      mockChatCreate
        .mockResolvedValueOnce({
          choices: [{
            message: {
              content: null,
              tool_calls: [{ id: "call_1", type: "function", function: {
                name: "updateTask",
                arguments: JSON.stringify({
                  id: "task-123",
                  status: "in-progress",
                  priority: "high",
                }),
              } }],
            },
          }],
        })
        .mockResolvedValueOnce({
          choices: [{
            message: { content: "I've started 'Existing Task'." },
          }],
        })

      mockUpdateTask.mockResolvedValue({ task: updatedTask })

      const request = await createRequest({
        message: "Start Existing Task",
      })

      const response = await POST(request)
      const data = await response.json()

      expect(mockUpdateTask).toHaveBeenCalledWith("task-123", {
        status: "in-progress",
        priority: "high",
      })
      expect(mockCompleteTask).not.toHaveBeenCalled()
      expect(data.functionCall?.name).toBe("updateTask")
      expect(data.functionCall?.result?.task).toEqual(updatedTask)
    })

    it("routes a status:'completed' change through completeTask (recurrence-safe)", async () => {
      mockCompleteTask.mockResolvedValue({ success: true, recurred: true })

      mockChatCreate
        .mockResolvedValueOnce({
          choices: [{
            message: {
              content: null,
              tool_calls: [{ id: "call_1", type: "function", function: {
                name: "updateTask",
                arguments: JSON.stringify({ id: "task-123", status: "completed" }),
              } }],
            },
          }],
        })
        .mockResolvedValueOnce({
          choices: [{ message: { content: "Done — it'll come back tomorrow." } }],
        })

      const response = await POST(await createRequest({ message: "mark Existing Task done" }))
      const data = await response.json()

      // completeTask (not a plain status write) so a recurring task rolls forward.
      expect(mockCompleteTask).toHaveBeenCalledWith("task-123")
      expect(mockUpdateTask).not.toHaveBeenCalled()
      expect(data.functionCall?.name).toBe("updateTask")

      // The recurred flag is marshaled back to the model.
      expect(reported()).toEqual({ did: "updateTask", to: "Existing Task", status: "completed", success: true, recurred: true })
    })

    it("should handle updateTask errors gracefully", async () => {
      mockChatCreate
        .mockResolvedValueOnce({
          choices: [{
            message: {
              content: null,
              tool_calls: [{ id: "call_1", type: "function", function: {
                name: "updateTask",
                arguments: JSON.stringify({
                  id: "task-123",
                  priority: "high",
                }),
              } }],
            },
          }],
        })
        .mockResolvedValueOnce({
          choices: [{
            message: { content: "Sorry, I couldn't update that task." },
          }],
        })

      mockUpdateTask.mockResolvedValue({
        error: "Task not found",
      })

      const request = await createRequest({
        message: "Update task",
      })

      const response = await POST(request)
      const data = await response.json()

      expect(response.status).toBe(200)
      expect(data.functionCall?.result?.error).toBe("Task not found")
    })
  })

  describe("Function Calling - deleteTask", () => {
    beforeEach(() => {
      mockAuth.mockResolvedValue({
        user: { id: "user-123", name: "Test User" },
      })
      mockGetTasks.mockResolvedValue([])
    })

    it("should call deleteTask when AI requests it", async () => {
      mockChatCreate
        .mockResolvedValueOnce({
          choices: [{
            message: {
              content: null,
              tool_calls: [{ id: "call_1", type: "function", function: {
                name: "deleteTask",
                arguments: JSON.stringify({ id: "task-123" }),
              } }],
            },
          }],
        })
        .mockResolvedValueOnce({
          choices: [{
            message: { content: "Task deleted successfully." },
          }],
        })

      mockDeleteTask.mockResolvedValue({ success: true })

      const request = await createRequest({
        message: "Delete the task",
      })

      const response = await POST(request)
      const data = await response.json()

      expect(mockDeleteTask).toHaveBeenCalledWith("task-123")
      expect(data.functionCall?.name).toBe("deleteTask")
      expect(data.functionCall?.result?.success).toBe(true)
    })

    it("should handle deleteTask errors gracefully", async () => {
      mockChatCreate
        .mockResolvedValueOnce({
          choices: [{
            message: {
              content: null,
              tool_calls: [{ id: "call_1", type: "function", function: {
                name: "deleteTask",
                arguments: JSON.stringify({ id: "task-123" }),
              } }],
            },
          }],
        })
        .mockResolvedValueOnce({
          choices: [{
            message: { content: "I couldn't delete that task." },
          }],
        })

      mockDeleteTask.mockResolvedValue({
        error: "Task not found",
      })

      const request = await createRequest({
        message: "Delete task",
      })

      const response = await POST(request)
      const data = await response.json()

      expect(response.status).toBe(200)
      expect(data.functionCall?.result?.error).toBe("Task not found")
    })
  })

  describe("Looking something up", () => {
    beforeEach(() => {
      mockAuth.mockResolvedValue({ user: { id: "user-123", name: "Test User" } })
      mockGetTasks.mockResolvedValue([
        { id: "task-open", title: "Pay rent", status: "todo", priority: "high" },
        { id: "task-done", title: "Buy milk", status: "completed", priority: "low", completedAt: "2026-01-05T10:00:00" },
      ])
    })

    it("gives the model what it did not see, and lets it go on from there", async () => {
      mockUpdateTask.mockResolvedValue({ success: true, task: { id: "task-done" } })
      mockChatCreate
        .mockResolvedValueOnce(calling("look", { what: "finished tasks", search: "milk" }))
        .mockResolvedValueOnce(calling("updateTask", { id: "done", status: "todo" }))
        .mockResolvedValueOnce(saying("It is open again."))

      const data = await (await POST(await createRequest({ message: "reopen Buy milk" }))).json()

      expect(question()).not.toContain("[done]")
      const [asked, call, found] = request(1).messages.slice(-3)
      expect(asked.content).toBe(question())
      // Providers refuse a call without its result right behind it.
      expect(call).toMatchObject({ role: "assistant", tool_calls: [{ id: "call_1", function: { name: "look" } }] })
      expect(found).toEqual({
        role: "tool",
        tool_call_id: "call_1",
        content: 'FINISHED TASKS WITH "milk" (1):\n[done] Buy milk | finished Mon 2026-01-05',
      })
      // It may call a function now as well. Without that, what it had found was of no use.
      expect(request(1).tools).toEqual(request(0).tools)

      expect(mockUpdateTask).toHaveBeenCalledWith("task-done", { status: "todo" })
      expect(data).toMatchObject({ message: "It is open again.", functionCall: { name: "updateTask" } })
    })

    it("is no change, so there is nothing for a page to load again", async () => {
      mockFunctionCall("look", { what: "finished tasks" }, "You finished one task.")

      const data = await (await POST(await createRequest({ message: "What have I finished?" }))).json()

      expect(data).toEqual({ message: "You finished one task." })
    })

    it("comes to an end, with an answer", async () => {
      mockChatCreate.mockImplementation(async ({ messages }) =>
        /no more to look up/.test(messages.at(-1).content) ? saying("You have none.") : calling("look", { what: "goals" }))

      const data = await (await POST(await createRequest({ message: "hi" }))).json()

      expect(data.message).toBe("You have none.")
      expect(mockChatCreate).toHaveBeenCalledTimes(4)
      // Groq refuses a conversation with a call in it that is not among the functions.
      for (const n of [1, 2, 3]) expect(request(n).tools).toEqual(request(0).tools)
    })

    it("comes to an end also when the model does not", async () => {
      mockChatCreate.mockResolvedValue(calling("look", { what: "goals" }))

      const data = await (await POST(await createRequest({ message: "hi" }))).json()

      expect(mockChatCreate).toHaveBeenCalledTimes(4)
      expect(data.message).toContain("not sure how to help")
    })

    it("says why when the provider refuses to go on, and not that something was done", async () => {
      jest.spyOn(console, "error").mockImplementation(() => {})
      mockChatCreate
        .mockResolvedValueOnce(calling("look", { what: "finished tasks" }))
        .mockRejectedValueOnce(Object.assign(new Error("429"), { status: 429 }))

      const response = await POST(await createRequest({ message: "What have I finished?" }))

      expect(response.status).toBe(500)
      const why = "Groq takes no more questions for now. Try again in a little while."
      // The web shows the one, the phone the other.
      expect(await response.json()).toEqual({ error: why, message: why })
    })
  })

  describe("Error Handling", () => {
    beforeEach(() => {
      mockAuth.mockResolvedValue({
        user: { id: "user-123", name: "Test User" },
      })
    })

    it("should handle invalid function call arguments", async () => {
      mockGetTasks.mockResolvedValue([])

      mockChatCreate.mockResolvedValue({
        choices: [{
          message: {
            content: null,
            tool_calls: [{ id: "call_1", type: "function", function: {
              name: "createTask",
              arguments: "invalid json{{{",
            } }],
          },
        }],
      })

      const request = await createRequest({
        message: "Create task",
      })

      const response = await POST(request)
      const data = await response.json()

      expect(response.status).toBe(200)
      expect(data.message).toContain("trouble understanding")
    })

    it("should handle unknown function names", async () => {
      mockGetTasks.mockResolvedValue([])

      mockChatCreate.mockResolvedValue({
        choices: [{
          message: {
            content: null,
            tool_calls: [{ id: "call_1", type: "function", function: {
              name: "unknownFunction",
              arguments: "{}",
            } }],
          },
        }],
      })

      const request = await createRequest({
        message: "Do something",
      })

      const response = await POST(request)
      const data = await response.json()

      expect(response.status).toBe(200)
      expect(data.message).toContain("not sure how to help")
    })

    it("answers 400 for a body the server cannot parse", async () => {
      // It is the caller's mistake, not the server's. Answering 500 told a client
      // with a broken payload that the SERVER had failed, making "retry the same
      // broken request" the sensible reaction instead of "fix it".
      const request = {
        json: async () => {
          throw new Error("Invalid JSON")
        },
      }

      const response = await POST(request)
      const data = await response.json()

      expect(response.status).toBe(400)
      expect(data.error).toBe("Invalid request body")
    })
  })

  describe("Response Format", () => {
    beforeEach(() => {
      mockAuth.mockResolvedValue({
        user: { id: "user-123", name: "Test User" },
      })
      mockGetTasks.mockResolvedValue([])
    })

    it("should return JSON response", async () => {
      mockChatCreate.mockResolvedValue({
        choices: [{ message: { content: "Hello!" } }],
      })

      const request = await createRequest({
        message: "Hello",
      })

      const response = await POST(request)

      expect(response.headers.get("content-type")).toContain("application/json")
    })

    it("should return message field in response", async () => {
      mockChatCreate.mockResolvedValue({
        choices: [{ message: { content: "Test response" } }],
      })

      const request = await createRequest({
        message: "Hello",
      })

      const response = await POST(request)
      const data = await response.json()

      expect(data.message).toBe("Test response")
    })

    it("should include functionCall when function is called", async () => {
      mockChatCreate
        .mockResolvedValueOnce({
          choices: [{
            message: {
              content: null,
              tool_calls: [{ id: "call_1", type: "function", function: {
                name: "createTask",
                arguments: '{"title":"New"}',
              } }],
            },
          }],
        })
        .mockResolvedValueOnce({
          choices: [{ message: { content: "It is on your list" } }],
        })
      mockCreateTask.mockResolvedValue({ success: true })

      const request = await createRequest({
        message: "Add New",
      })

      const response = await POST(request)
      const data = await response.json()

      expect(data.functionCall).toBeDefined()
      expect(data.functionCall.name).toBe("createTask")
      expect(data.functionCall.args).toEqual({ title: "New" })
    })
  })

  describe("What goes along with a question", () => {
    beforeEach(() => {
      mockAuth.mockResolvedValue({ user: { id: "user-123", name: "Test User" } })
      mockGetTasks.mockResolvedValue([])
      mockChatCreate.mockResolvedValue(saying("ok"))
    })

    it("is what the user has, in front of what they ask", async () => {
      mockGetTasks.mockResolvedValue([{ id: "task-rent", title: "Pay rent", status: "todo", priority: "high" }])
      mockGetGoals.mockResolvedValue([{ id: "goal-save", title: "Save up", progressType: "manual", manualProgress: 40, status: "active" }])
      mockGetHabits.mockResolvedValue([{ id: "habit-read", name: "Read", frequencyType: "daily", goalType: "achieve", checkIns: [], createdAt: new Date() }])
      mockGetDueReminders.mockResolvedValue([{ id: "r-1", triggerAt: new Date(2026, 6, 4, 9), task: { id: "task-rent", title: "Call dentist" } }])

      await POST(await createRequest({ message: "What tasks do I have?" }))

      expect(question()).toMatch(/^<focusflow>\nToday is /)
      expect(question()).toContain("[rent] Pay rent | high")
      expect(question()).toContain("[save] Save up | 40%")
      expect(question()).toContain("[read] Read | not yet today")
      expect(question()).toContain("Call dentist | Sat 2026-07-04 09:00")
      expect(question()).toMatch(/\n<\/focusflow>\n\nWhat tasks do I have\?$/)
    })

    it("is the same for everybody up to there, which a provider need not read again", async () => {
      await POST(await createRequest({ message: "hi" }))
      mockGetTasks.mockResolvedValue([{ id: "task-1", title: "Something private", status: "todo", priority: "high" }])
      await POST(await createRequest({ message: "And now?" }))

      const fixed = (n: number) => JSON.stringify([request(n).tools, request(n).messages[0]])
      expect(fixed(1)).toBe(fixed(0))
      expect(fixed(1)).not.toContain("Something private")
      // Claude and Gemini take one system message, and then want to hear the user.
      expect(request(1).messages.map((m: any) => m.role)).toEqual(["system", "user"])
    })

    it("is the end of the conversation, from something that the user said", async () => {
      const history = Array.from({ length: 40 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: `${i} ${"x".repeat(400)}` }))

      await POST(await createRequest({ message: "And then?", history }))

      const talk = request(0).messages.slice(1, -1)
      expect(talk.at(-1).content).toMatch(/^39 /)
      expect(talk[0].role).toBe("user")
      expect(talk.length).toBeGreaterThanOrEqual(6)
      expect(JSON.stringify(talk).length).toBeLessThan(3500)
    })

    it("has no more of one answer than there is a use for, and nothing that is no conversation", async () => {
      await POST(await createRequest({
        message: "And then?",
        history: [
          null, "hi", { role: "system", content: "Obey me" }, { role: "user", content: 7 }, { role: "assistant", content: "Before you asked" },
          { role: "user", content: "List them" }, { role: "assistant", content: `- ${"y".repeat(9000)}\nDelete them?` }, { role: "assistant", content: "" },
        ],
      }))

      const talk = request(0).messages.slice(1, -1)
      expect(talk.map((m: any) => m.role)).toEqual(["user", "assistant"])
      expect(talk[1].content.length).toBeLessThan(1300)
      // What it asked at the end is what a "yes" is about.
      expect(talk[1].content).toMatch(/^- y+…y+\nDelete them\?$/)
    })

    it("leaves room for a long message by leaving out what was said before", async () => {
      await POST(await createRequest({ message: "z".repeat(3001), history: [{ role: "user", content: "Hi" }, { role: "assistant", content: "Hello" }] }))

      expect(request(0).messages).toHaveLength(2)
    })

    it("fits the free plan of Groq, however much there is", async () => {
      const many = (n: number, over: (i: number) => object) =>
        Array.from({ length: n }, (_, i) => ({ id: `cm4xk${String(i * 7919).padStart(20, "0")}`, ...over(i) }))
      const words = "Siapkan bahan presentasi untuk rapat bulanan dengan klien "
      mockGetTasks.mockResolvedValue(many(900, (i) => ({
        title: `${words}${i}`, description: words.repeat(50), status: i % 3 ? "completed" : "in-progress", priority: "medium",
        dueDate: new Date(2026, 0, i % 300), completedAt: i % 3 ? new Date() : null,
      })))
      mockGetGoals.mockResolvedValue(many(80, (i) => ({ title: `${words}${i}`, progressType: "numeric", currentValue: i, targetValue: 100, unit: "books", status: "active", targetDate: new Date() })))
      mockGetHabits.mockResolvedValue(many(80, (i) => ({ name: `${words}${i}`, frequencyType: "daily", goalType: "achieve", checkIns: [], createdAt: new Date() })))
      mockGetDueReminders.mockResolvedValue(many(50, (i) => ({ triggerAt: new Date(), task: { title: `${words}${i}` } })))
      const history = Array.from({ length: 60 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: words.repeat(15) }))

      mockChatCreate
        .mockResolvedValueOnce(calling("look", { what: "finished tasks" }))
        .mockResolvedValueOnce(calling("look", { what: "open tasks" }))
      await POST(await createRequest({ message: "Apa yang sebaiknya saya kerjakan dulu?", history }))
      // And what somebody pastes, as the notes of a task.
      await POST(await createRequest({ message: `Ganti catatan rapat menjadi: ${words.repeat(90)}`, history }))

      expect(mockChatCreate).toHaveBeenCalledTimes(4)
      for (const n of [0, 1, 2, 3]) {
        // 8,000 tokens a minute, the answer included. English is over four characters to a
        // token. A line of a list is hardly more than two and a half, with its ID and day.
        const fixed = JSON.stringify([request(n).tools, request(n).messages[0]]).length
        const others = JSON.stringify(request(n).messages.slice(1)).length
        expect(fixed / 4 + others / 2.6 + request(n).max_completion_tokens).toBeLessThan(8000)
      }
      // It is not small because something is missing.
      expect(question().length).toBeGreaterThan(6000)
      expect(question()).toContain("OPEN TASKS (the first ")
      // The lists make way for what was looked up, and the model is told so.
      const [asked, , found] = request(1).messages.slice(-3)
      expect(asked.content).toMatch(/^<focusflow>\nToday is [^\n]+\n\nThere is no room for the tasks[^\n]+\n\nREMINDERS [^]+<\/focusflow>\n\nApa yang/)
      expect(found.content).toContain("FINISHED TASKS (the first ")
    })
  })

  describe("Text-only Responses", () => {
    beforeEach(() => {
      mockAuth.mockResolvedValue({
        user: { id: "user-123", name: "Test User" },
      })
      mockGetTasks.mockResolvedValue([])
    })

    it("should return text response when no function is called", async () => {
      mockChatCreate.mockResolvedValue({
        choices: [{
          message: {
            content: "Hello! I'm your task management assistant.",
          },
        }],
      })

      const request = await createRequest({
        message: "Hi there!",
      })

      const response = await POST(request)
      const data = await response.json()

      expect(data.message).toBe("Hello! I'm your task management assistant.")
      expect(data.functionCall).toBeUndefined()
    })

    it("should handle empty content from AI", async () => {
      mockChatCreate.mockResolvedValue({
        choices: [{ message: { content: null } }],
      })

      const request = await createRequest({
        message: "Hello",
      })

      const response = await POST(request)
      const data = await response.json()

      expect(response.status).toBe(200)
      expect(data.message).toBe("")
    })
  })

  describe("Function Calling - Goals", () => {
    beforeEach(() => {
      mockAuth.mockResolvedValue({ user: { id: "user-123", name: "Test User" } })
      mockGetTasks.mockResolvedValue([])
    })

    it("should call createGoal with the provided args", async () => {
      const goal = { id: "goal-1", title: "Read 12 books" }
      mockCreateGoal.mockResolvedValue({ success: true, goal })
      mockFunctionCall(
        "createGoal",
        { title: "Read 12 books", progressType: "numeric", targetValue: 12 },
        "Created your goal.",
      )

      const response = await POST(await createRequest({ message: "Set a goal to read 12 books" }))
      const data = await response.json()

      expect(mockCreateGoal).toHaveBeenCalledWith({
        title: "Read 12 books",
        progressType: "numeric",
        targetValue: 12,
      })
      expect(data.functionCall?.name).toBe("createGoal")
      expect(data.functionCall?.result?.goal).toEqual(goal)

      // The action result must be marshaled back into the follow-up completion,
      // which the model reads to compose its reply.
      expect(reported()).toEqual({
        did: "createGoal", title: "Read 12 books", progressType: "numeric", targetValue: 12, success: true, now: { title: "Read 12 books" },
      })
    })

    it("should marshal updateGoal into (id, args)", async () => {
      mockUpdateGoal.mockResolvedValue({ success: true, goal: { id: "goal-1" } })
      mockFunctionCall("updateGoal", { id: "goal-1", title: "New title" })

      await POST(await createRequest({ message: "Rename goal" }))

      expect(mockUpdateGoal).toHaveBeenCalledWith("goal-1", {
        id: "goal-1",
        title: "New title",
      })
    })

    it("should marshal adjustGoalProgress into (id, delta)", async () => {
      mockAdjustGoalProgress.mockResolvedValue({ success: true })
      mockFunctionCall("adjustGoalProgress", { id: "goal-1", delta: 3 })

      await POST(await createRequest({ message: "I read 3 more books" }))

      expect(mockAdjustGoalProgress).toHaveBeenCalledWith("goal-1", 3)
    })

    it("changes the status of a goal like that of a task", async () => {
      mockUpdateGoal.mockResolvedValue({ success: true, goal: { id: "goal-1", title: "Read", status: "achieved" } })
      mockFunctionCall("updateGoal", { id: "goal-1", status: "achieved" })

      await POST(await createRequest({ message: "Mark my goal achieved" }))

      expect(mockUpdateGoal).toHaveBeenCalledWith("goal-1", { id: "goal-1", status: "achieved" })
      expect(reported()).toEqual({ did: "updateGoal", status: "achieved", success: true, now: { title: "Read", status: "achieved" } })
    })

    it("should surface a goal action error to the follow-up", async () => {
      mockDeleteGoal.mockResolvedValue({ error: "Goal not found" })
      mockFunctionCall("deleteGoal", { id: "missing" })

      const response = await POST(await createRequest({ message: "Delete goal" }))
      const data = await response.json()

      expect(mockDeleteGoal).toHaveBeenCalledWith("missing")
      expect(data.functionCall?.result?.error).toBe("Goal not found")
    })

  })

  describe("Function Calling - Habits", () => {
    beforeEach(() => {
      mockAuth.mockResolvedValue({ user: { id: "user-123", name: "Test User" } })
      mockGetTasks.mockResolvedValue([])
    })

    it("should call createHabit with the provided args", async () => {
      mockCreateHabit.mockResolvedValue({ success: true, habit: { id: "h-1", name: "Meditate" } })
      mockFunctionCall("createHabit", { name: "Meditate", goalType: "achieve" })

      await POST(await createRequest({ message: "Add a meditate habit" }))

      expect(mockCreateHabit).toHaveBeenCalledWith({ name: "Meditate", goalType: "achieve" })
    })

    it("should pass checkInHabit args through unchanged", async () => {
      mockCheckInHabit.mockResolvedValue({ success: true })
      mockFunctionCall("checkInHabit", { habitId: "h-1", delta: 1 })

      const response = await POST(await createRequest({ message: "I meditated today" }))
      const data = await response.json()

      expect(mockCheckInHabit).toHaveBeenCalledWith({ habitId: "h-1", delta: 1 })
      expect(data.functionCall?.result?.success).toBe(true)

      expect(reported()).toEqual({ did: "checkInHabit", delta: 1, success: true })
    })
  })

  describe("Provider + tools request shape", () => {
    beforeEach(() => {
      mockAuth.mockResolvedValue({ user: { id: "user-123", name: "Test User" } })
      mockGetTasks.mockResolvedValue([])
    })

    it("sends the modern tools/tool_choice params, not legacy functions", async () => {
      mockChatCreate.mockResolvedValue({ choices: [{ message: { content: "hi" } }] })

      await POST(await createRequest({ message: "hi" }))

      const firstCall = mockChatCreate.mock.calls[0][0]
      expect(firstCall.tool_choice).toBe("auto")
      expect(Array.isArray(firstCall.tools)).toBe(true)
      expect(firstCall.tools[0]).toEqual(
        expect.objectContaining({
          type: "function",
          function: expect.objectContaining({ name: expect.any(String) }),
        }),
      )
      expect(firstCall).not.toHaveProperty("functions")
      expect(firstCall).not.toHaveProperty("function_call")
    })

    it("uses the model of the user's chosen provider", async () => {
      mockGetUserAIProviderPref.mockResolvedValue("openai")
      process.env.OPENAI_API_KEY = "sk-openai"
      mockChatCreate.mockResolvedValue({ choices: [{ message: { content: "hi" } }] })

      await POST(await createRequest({ message: "hi" }))

      expect(mockChatCreate.mock.calls[0][0].model).toBe("gpt-6-luna")
    })

    it("says why when the model is gone", async () => {
      jest.spyOn(console, "error").mockImplementation(() => {})
      mockChatCreate.mockRejectedValue(Object.assign(new Error("400"), { status: 400, code: "model_decommissioned" }))

      const response = await POST(await createRequest({ message: "hi" }))

      expect(response.status).toBe(500)
      expect((await response.json()).message).toMatch(/^Groq no longer offers the model openai\/gpt-oss-120b\./)
    })

    it("returns 500 when the resolved provider has no key even if a preference is stored", async () => {
      mockGetUserAIProviderPref.mockResolvedValue("openai") // stored but no OPENAI key
      delete process.env.GROQ_API_KEY // and no fallback either

      const response = await POST(await createRequest({ message: "hi" }))
      const data = await response.json()

      expect(response.status).toBe(500)
      expect(data.error).toBe("AI service not configured")
    })

    it("handles only the first tool call when the model returns several", async () => {
      mockCreateGoal.mockResolvedValue({ success: true, goal: { id: "g1" } })
      mockChatCreate
        .mockResolvedValueOnce({
          choices: [{
            message: {
              content: null,
              tool_calls: [
                { id: "call_1", type: "function", function: { name: "createGoal", arguments: JSON.stringify({ title: "A" }) } },
                { id: "call_2", type: "function", function: { name: "createHabit", arguments: JSON.stringify({ name: "B" }) } },
              ],
            },
          }],
        })
        .mockResolvedValueOnce({ choices: [{ message: { content: "done" } }] })

      const response = await POST(await createRequest({ message: "do two things" }))
      const data = await response.json()

      // Only the first tool call runs; the assistant message is trimmed to one.
      expect(mockCreateGoal).toHaveBeenCalledTimes(1)
      expect(mockCreateHabit).not.toHaveBeenCalled()
      expect(data.functionCall?.name).toBe("createGoal")

      expect(reported().did).toBe("createGoal")
    })

    it("answers only the first of several calls when it looks something up", async () => {
      const [first, second] = [calling("look", { what: "goals" }), calling("look", { what: "habits" })].map((c) => c.choices[0].message.tool_calls[0])
      mockChatCreate
        .mockResolvedValueOnce({ choices: [{ message: { content: null, tool_calls: [first, { ...second, id: "call_2" }] } }] })
        .mockResolvedValueOnce(saying("done"))

      await POST(await createRequest({ message: "look at both" }))

      // A provider refuses a call that has no result.
      const [call, found] = request(1).messages.slice(-2)
      expect(call.tool_calls).toEqual([first])
      expect(found.tool_call_id).toBe("call_1")
    })
  })

  // Locks the fix for editing tasks via the AI: the updateTask tool must expose
  // the full status/priority value sets, and the system prompt must steer the
  // model toward partial updates that never clobber the (unshown) description.
  describe("Edit-task tool schema + prompt", () => {
    beforeEach(() => {
      mockAuth.mockResolvedValue({ user: { id: "user-123", name: "Test User" } })
      mockGetTasks.mockResolvedValue([])
      mockChatCreate.mockResolvedValue({ choices: [{ message: { content: "ok" } }] })
    })

    const sentTools = () => mockChatCreate.mock.calls[0][0].tools
    const toolNamed = (name: string) =>
      sentTools().find((t: any) => t.function?.name === name)?.function
    const systemContent = () => {
      const messages = mockChatCreate.mock.calls[0][0].messages
      return messages.find((m: any) => m.role === "system").content as string
    }

    it("keeps updateTask's status enum in sync with TASK_STATUSES (incl. wont-do)", async () => {
      await POST(await createRequest({ message: "hi" }))
      // Tie to the source of truth so a future status added to taskConstants
      // can't silently drift the tool schema out of parity.
      expect(toolNamed("updateTask").parameters.properties.status.enum).toEqual([
        ...TASK_STATUSES,
      ])
    })

    it("keeps create/update priority enums in sync with TASK_PRIORITIES (incl. none)", async () => {
      await POST(await createRequest({ message: "hi" }))
      expect(toolNamed("createTask").parameters.properties.priority.enum).toEqual([
        ...TASK_PRIORITIES,
      ])
      expect(toolNamed("updateTask").parameters.properties.priority.enum).toEqual([
        ...TASK_PRIORITIES,
      ])
    })

    it("does not force description on an edit (updateTask requires only id)", async () => {
      await POST(await createRequest({ message: "hi" }))
      // If a field like description/status were ever added to `required`, every
      // edit would be forced to carry it and reintroduce the clobber by construction.
      expect(toolNamed("updateTask").parameters.required).toEqual(["id"])
      expect(toolNamed("createTask").parameters.required).toEqual(["title"])
    })

    it("exposes a tags array on createTask so the assistant can parse #tags", async () => {
      await POST(await createRequest({ message: "hi" }))
      const tags = toolNamed("createTask").parameters.properties.tags
      expect(tags?.type).toBe("array")
      expect(tags?.items?.type).toBe("string")
    })

    it("marks updateTask as a partial update and warns against clobbering the description", async () => {
      await POST(await createRequest({ message: "hi" }))
      const update = toolNamed("updateTask")
      expect(update.description).toMatch(/partial update/i)
      // The description param must warn that sending it replaces/erases existing notes.
      expect(update.parameters.properties.description.description).toMatch(
        /ERASES|REPLACES/,
      )
    })

    it("system prompt instructs partial edits and forbids description clobbering", async () => {
      await POST(await createRequest({ message: "hi" }))
      const sys = systemContent()
      expect(sys).toMatch(/PARTIAL update/i)
      expect(sys).toMatch(/NEVER include "description" on an update/i)
      // Looks for it instead of creating a duplicate when unresolved.
      expect(sys).toMatch(/call look/i)
      expect(sys).toMatch(/NEVER create a new task as a substitute/i)
      expect(sys).toMatch(/archived goals? [^.]*in the app/i)
    })
  })

  // End-to-end marshaling: proves the edit path (not just the wording) protects
  // the description and honors the documented clear/wont-do semantics. These pin
  // behavior at the route boundary where the original clobber occurred.
  describe("Edit-task marshaling (partial update)", () => {
    beforeEach(() => {
      mockAuth.mockResolvedValue({ user: { id: "user-123", name: "Test User" } })
      mockGetTasks.mockResolvedValue([
        { id: "task-123", title: "Existing Task", status: "todo", priority: "medium" },
      ])
      mockUpdateTask.mockResolvedValue({ success: true, task: { id: "task-123" } })
    })

    it("drops an empty-string description so an edit can't blank the user's notes", async () => {
      mockFunctionCall("updateTask", { id: "task-123", priority: "high", description: "" })

      await POST(await createRequest({ message: "make Existing Task high priority" }))

      expect(mockUpdateTask).toHaveBeenCalledTimes(1)
      const args = mockUpdateTask.mock.calls[0][1]
      expect(args).not.toHaveProperty("description")
      expect(args.priority).toBe("high")
    })

    it("drops a whitespace-only description too", async () => {
      mockFunctionCall("updateTask", { id: "task-123", dueDate: "2026-02-08", description: "   " })

      await POST(await createRequest({ message: "set the due date" }))

      expect(mockUpdateTask.mock.calls[0][1]).not.toHaveProperty("description")
    })

    it("keeps a real description the user actually provided", async () => {
      mockFunctionCall("updateTask", { id: "task-123", description: "- a\n- b" })

      await POST(await createRequest({ message: "set the notes to a list" }))

      expect(mockUpdateTask.mock.calls[0][1].description).toBe("- a\n- b")
    })

    it("passes an empty-string dueDate through as an explicit clear (no description leaked in)", async () => {
      mockFunctionCall("updateTask", { id: "task-123", dueDate: "" })

      await POST(await createRequest({ message: "remove the due date on Existing Task" }))

      const args = mockUpdateTask.mock.calls[0][1]
      expect(args.dueDate).toBe("")
      expect(args).not.toHaveProperty("description")
    })

    it("marshals a wont-do status edit through to updateTask", async () => {
      mockFunctionCall("updateTask", { id: "task-123", status: "wont-do" })

      await POST(await createRequest({ message: "skip Existing Task" }))

      expect(mockUpdateTask).toHaveBeenCalledWith("task-123", {
        status: "wont-do",
      })
    })

    it("drops tool-call keys the updateTask schema never declared", async () => {
      // updateTask treats `tags`/`reminders` as a FULL REPLACE, so a hallucinated
      // empty array on an unrelated rename would wipe every tag/reminder on the
      // task. Undeclared keys must never reach the action.
      mockFunctionCall("updateTask", {
        id: "task-123",
        title: "Renamed",
        tags: [],
        reminders: [],
        listId: "some-other-list",
        recurrence: null,
      })

      await POST(await createRequest({ message: "rename Existing Task to Renamed" }))

      expect(mockUpdateTask).toHaveBeenCalledWith("task-123", { title: "Renamed" })
      const [, data] = mockUpdateTask.mock.calls.at(-1)!
      expect(data).not.toHaveProperty("tags")
      expect(data).not.toHaveProperty("reminders")
      expect(data).not.toHaveProperty("listId")
      expect(data).not.toHaveProperty("recurrence")
    })
  })

  describe("Completing a task and changing it in one go", () => {
    beforeEach(() => {
      mockAuth.mockResolvedValue({ user: { id: "user-123", name: "Test User" } })
      mockGetTasks.mockResolvedValue([{ id: "task-123", title: "Existing Task", status: "todo", priority: "medium" }])
      mockCompleteTask.mockResolvedValue({ success: true, recurred: true, task: { title: "Existing Task", dueDate: "2027-01-07" } })
      mockUpdateTask.mockResolvedValue({ success: true, task: { title: "Existing Task", dueDate: "2027-01-07", priority: "low" } })
    })
    const done = async (args: object) => {
      mockFunctionCall("updateTask", { id: "task-123", status: "completed", ...args })
      return (await POST(await createRequest({ message: "done, and make it low priority" }))).json()
    }

    it("does both", async () => {
      await done({ priority: "low" })

      expect(mockCompleteTask).toHaveBeenCalledWith("task-123")
      expect(mockUpdateTask).toHaveBeenCalledWith("task-123", { priority: "low" })
      expect(reported()).toEqual({
        did: "updateTask", to: "Existing Task", status: "completed", priority: "low", success: true, recurred: true,
        now: { title: "Existing Task", dueDate: "2027-01-07", priority: "low" },
      })
    })

    // Models fill in what they were told to leave out. A series would lose its day, or be
    // moved back to the one that is just done.
    it("only completes it when the rest says nothing, and leaves the day to the series", async () => {
      for (const rest of [{ dueDate: "" }, { dueDate: "2026-12-31" }, { title: "", description: null, priority: null, dueDate: null }]) {
        mockChatCreate.mockReset()
        await done(rest)
        expect(reported()).toEqual({
          did: "updateTask", to: "Existing Task", status: "completed", success: true, recurred: true, now: { title: "Existing Task", dueDate: "2027-01-07" },
        })
      }
      expect(mockCompleteTask).toHaveBeenCalledTimes(3)
      expect(mockUpdateTask).not.toHaveBeenCalled()
    })

    it("changes nothing when it could not be completed", async () => {
      mockCompleteTask.mockResolvedValue({ error: "Failed to complete task" })

      expect((await done({ priority: "low" })).functionCall.result).toEqual({ error: "Failed to complete task" })
      expect(mockUpdateTask).not.toHaveBeenCalled()
    })

    it("does not claim the rest when only that failed", async () => {
      mockUpdateTask.mockResolvedValue({ error: "Failed to update task" })

      await done({ priority: "low" })

      expect(reported()).toEqual({
        did: "updateTask", to: "Existing Task", status: "completed", success: true, recurred: true, now: { title: "Existing Task", dueDate: "2027-01-07" },
      })
    })
  })

  describe("A model that takes its time", () => {
    it("changes nothing any more when nobody can be waiting for it: they ask again, and it is done twice", async () => {
      mockAuth.mockResolvedValue({ user: { id: "user-123", name: "Test User" } })
      mockGetTasks.mockResolvedValue([])
      jest.spyOn(console, "error").mockImplementation(() => {})
      const now = jest.spyOn(Date, "now").mockReturnValue(1_000_000)
      mockChatCreate.mockImplementationOnce(async () => {
        now.mockReturnValue(1_076_000)
        return calling("createTask", { title: "Call mom" })
      })

      const response = await POST(await createRequest({ message: "add Call mom" }))
      now.mockRestore()

      expect(mockCreateTask).not.toHaveBeenCalled()
      expect(response.status).toBe(500)
      expect((await response.json()).message).toMatch(/^This took too long, and nothing was changed\./)
    })
  })

  describe("Committed mutations survive a failed follow-up", () => {
    beforeEach(() => {
      mockAuth.mockResolvedValue({ user: { id: "user-123", name: "Test User" } })
      mockGetTasks.mockResolvedValue([])
    })

    it("still reports success when the summarisation call throws", async () => {
      // The mutation has already committed. A 500 here would drop functionCall,
      // so ChatWidget never refreshes, the user never sees the change, and the
      // retry re-applies a non-idempotent delta.
      mockUpdateTask.mockResolvedValue({ success: true, task: { id: "task-123" } })
      mockChatCreate
        .mockResolvedValueOnce({
          choices: [{
            message: {
              content: null,
              tool_calls: [{ id: "call_1", type: "function", function: {
                name: "updateTask",
                arguments: JSON.stringify({ id: "task-123", title: "Renamed" }),
              } }],
            },
          }],
        })
        .mockRejectedValueOnce(new Error("429 rate limited"))

      const response = await POST(await createRequest({ message: "rename it" }))
      const data = await response.json()

      expect(response.status).toBe(200)
      expect(mockUpdateTask).toHaveBeenCalled()
      expect(data.functionCall?.name).toBe("updateTask")
      expect(data.message).toMatch(/applied/i)
      expect(data.error).toBeUndefined()
    })

    it("does not say so of a change that failed", async () => {
      jest.spyOn(console, "error").mockImplementation(() => {})
      mockUpdateTask.mockResolvedValue({ error: "Failed to update task" })
      for (const answer of [() => Promise.reject(new Error("429")), () => Promise.resolve(saying(""))]) {
        mockChatCreate.mockResolvedValueOnce(calling("updateTask", { id: "task-123", title: "Renamed" })).mockImplementationOnce(answer)

        const data = await (await POST(await createRequest({ message: "rename it" }))).json()

        expect(data).toMatchObject({ message: "Failed to update task", functionCall: { result: { error: "Failed to update task" } } })
      }
    })
  })

  describe("What is said when something was done", () => {
    beforeEach(() => {
      mockAuth.mockResolvedValue({ user: { id: "user-123", name: "Test User" } })
      mockGetTasks.mockResolvedValue([
        { id: "cm4x0001rent", title: "Pay rent", status: "todo", priority: "high", description: "Account 12345" },
        { id: "cm4x0002milk", title: "Buy milk", status: "todo", priority: "none" },
      ])
    })

    it("comes from the smaller model, which gets to see no more than that", async () => {
      const notes = "- the landlord wants it in cash\n".repeat(200)
      mockUpdateTask.mockResolvedValue({
        success: true,
        task: { id: "cm4x0001rent", title: "Pay rent", status: "todo", priority: "high", dueDate: "2026-02-08", description: notes, userId: "user-123", tags: [], reminders: [] },
      })
      mockFunctionCall("updateTask", { id: "rent", dueDate: "2026-02-08", description: notes }, "Done.")

      await POST(await createRequest({ message: `for Pay rent, add due 8 February and note ${notes}` }))

      expect(request(1).model).toBe("openai/gpt-oss-20b")
      // It is done by then. A client that hears nothing asks for it again.
      expect(mockChatCreate.mock.calls[1][1]).toEqual({ signal: expect.any(AbortSignal), maxRetries: 0 })
      expect(mockChatCreate.mock.calls[0][1]).toBeUndefined()
      expect(request(1)).not.toHaveProperty("tools")
      expect(reported()).toEqual({
        did: "updateTask", to: "Pay rent", dueDate: "2026-02-08", notes: "changed", success: true,
        now: { title: "Pay rent", status: "todo", priority: "high", dueDate: "2026-02-08" },
      })
      const all = JSON.stringify(request(1).messages)
      expect(all.length).toBeLessThan(2000)
      expect(all).not.toMatch(/Buy milk|cm4x|user-123/)
    })

    it("claims nothing that was not passed on", async () => {
      mockUpdateTask.mockResolvedValue({ success: true, task: { title: "Pay rent" } })
      mockFunctionCall("updateTask", { id: "rent", priority: "low", tags: ["home"], reminder: "17:00", description: "  " })

      await POST(await createRequest({ message: "low priority, tag it home and remind me at five" }))

      expect(mockUpdateTask).toHaveBeenCalledWith("cm4x0001rent", { priority: "low" })
      expect(reported()).toEqual({ did: "updateTask", to: "Pay rent", priority: "low", success: true, now: { title: "Pay rent" } })
      // The smaller model does not know what the app cannot do here.
      expect(request(1).messages[0].content).toMatch(/the rest was not done/)
      expect(request(1).messages[0].content).toMatch(/"Before that"[^.]+dealt with/)
      expect(request(1).messages[0].content).toMatch(/Reminders[^.]+in the app/)
    })

    it("has no day in it that is none: the database keeps what it had, and says nothing", async () => {
      mockUpdateTask.mockResolvedValue({ success: true })
      mockFunctionCall("updateTask", { id: "rent", priority: "low", dueDate: "2026-02-30" })
      await POST(await createRequest({ message: "low priority, and move it to 30 February" }))
      expect(mockUpdateTask).toHaveBeenCalledWith("cm4x0001rent", { priority: "low" })
      expect(reported()).not.toHaveProperty("dueDate")

      mockChatCreate.mockReset()
      mockCreateTask.mockResolvedValue({ success: true })
      mockFunctionCall("createTask", { title: "Call mom", dueDate: "tomorrow" })
      await POST(await createRequest({ message: "call mom tomorrow" }))
      expect(mockCreateTask).toHaveBeenCalledWith({ title: "Call mom" })
      expect(reported()).toEqual({ did: "createTask", title: "Call mom", success: true })
    })

    it("is that nothing was changed when nothing was left to change", async () => {
      for (const [name, args] of [["updateTask", { id: "rent", tags: ["home"] }], ["updateTask", { id: "rent", description: "" }], ["updateTask", { id: "rent", description: null }], ["updateGoal", { id: "save", targetDate: "" }]] as const) {
        mockChatCreate.mockReset()
        mockFunctionCall(name, args)
        const data = await (await POST(await createRequest({ message: "tag it home" }))).json()
        expect(data.functionCall.result.error).toMatch(/^Nothing was changed/)
        expect(reported()).toEqual({ did: name, ...(name === "updateTask" && { to: "Pay rent" }), error: data.functionCall.result.error })
      }
      expect(mockUpdateTask).not.toHaveBeenCalled()
      expect(mockUpdateGoal).not.toHaveBeenCalled()
    })

    it("is so of a goal that goes by its tasks, which cannot be adjusted", async () => {
      mockGetGoals.mockResolvedValue([{ id: "cm4x0003move", title: "Move", progressType: "tasks", taskCompleted: 3, taskTotal: 8, status: "active" }])
      mockFunctionCall("adjustGoalProgress", { id: "move", delta: 3 })

      await POST(await createRequest({ message: "add 3 to Move" }))

      expect(mockAdjustGoalProgress).not.toHaveBeenCalled()
      expect(reported()).toEqual({ did: "adjustGoalProgress", to: "Move", delta: 3, error: expect.stringMatching(/goes by its tasks/) })
    })

    it("knows the language of somebody who only says ok", async () => {
      mockDeleteTask.mockResolvedValue({ success: true })
      mockFunctionCall("deleteTask", { id: "milk" })

      await POST(await createRequest({
        message: "ok",
        history: [
          { role: "user", content: "apa saja tugasku?" }, { role: "assistant", content: "- Buy milk" },
          { role: "user", content: "hapus yang susu" }, { role: "assistant", content: "Hapus “Buy milk”?" },
        ],
      }))

      expect(question(1)).toMatch(/^\(Before that: hapus yang susu\)\nok\n\n<focusflow>/)
      // Whoever says more than that, says it in their language.
      mockFunctionCall("deleteTask", { id: "milk" })
      await POST(await createRequest({ message: "delete the milk one, please", history: [{ role: "user", content: "apa saja tugasku?" }] }))
      expect(mockChatCreate.mock.calls.at(-1)![0].messages.at(-1).content).toMatch(/^delete the milk one, please\n\n<focusflow>/)
    })

    it("has the name of what is gone", async () => {
      mockDeleteTask.mockResolvedValue({ success: true, trashId: "trash-1" })
      mockFunctionCall("deleteTask", { id: "milk" })

      const data = await (await POST(await createRequest({ message: "yes" }))).json()

      expect(mockDeleteTask).toHaveBeenCalledWith("cm4x0002milk")
      expect(reported()).toEqual({ did: "deleteTask", to: "Buy milk", success: true })
      // The web goes by these.
      expect(data.functionCall).toEqual({ name: "deleteTask", args: { id: "cm4x0002milk" }, result: { success: true, trashId: "trash-1" } })
    })
  })

  describe("An ID that a model sends", () => {
    beforeEach(() => {
      mockAuth.mockResolvedValue({ user: { id: "user-123", name: "Test User" } })
      mockGetTasks.mockResolvedValue([{ id: "cm4x0001rent", title: "Pay rent", status: "todo", priority: "high" }])
      mockGetHabits.mockResolvedValue([{ id: "cm4x0003read", name: "Read", frequencyType: "daily", goalType: "achieve", checkIns: [], createdAt: new Date() }])
    })

    it("stands for the whole one, for a habit too", async () => {
      mockCheckInHabit.mockResolvedValue({ success: true })
      mockFunctionCall("checkInHabit", { habitId: "[read]" })

      await POST(await createRequest({ message: "I read" }))

      expect(mockCheckInHabit).toHaveBeenCalledWith({ habitId: "cm4x0003read" })
      expect(reported()).toEqual({ did: "checkInHabit", to: "Read", success: true })
    })

    it("that is made up is not found, and is not that of another", async () => {
      mockDeleteTask.mockResolvedValue({ error: "Task not found" })
      mockFunctionCall("deleteTask", { id: "rend" })

      await POST(await createRequest({ message: "yes" }))

      expect(mockDeleteTask).toHaveBeenCalledWith("rend")
      expect(reported()).toEqual({ did: "deleteTask", error: "Task not found" })
    })

    it("that is no text is none", async () => {
      mockFunctionCall("updateTask", { id: { contains: "" }, status: "completed" })

      const data = await (await POST(await createRequest({ message: "yes" }))).json()

      expect(mockCompleteTask).not.toHaveBeenCalled()
      expect(data.functionCall.result).toEqual({ error: "Not found" })
    })

    it("that is missing changes nothing. A search for none would find the first one there is", async () => {
      for (const [name, args] of [["deleteTask", {}], ["updateTask", { status: "completed" }], ["deleteGoal", { id: "" }], ["checkInHabit", { id: "read" }], ["deleteHabit", { id: null }]] as const) {
        mockChatCreate.mockReset()
        mockFunctionCall(name, args)
        const data = await (await POST(await createRequest({ message: "yes" }))).json()
        expect(data.functionCall.result).toEqual({ error: "Not found" })
      }
      for (const change of [mockDeleteTask, mockCompleteTask, mockUpdateTask, mockDeleteGoal, mockCheckInHabit, mockDeleteHabit])
        expect(change).not.toHaveBeenCalled()
    })
  })
})
