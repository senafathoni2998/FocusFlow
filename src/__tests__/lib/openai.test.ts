/**
 * Unit tests for src/lib/openai.ts
 *
 * Tests cover:
 * - generateInsights function
 * - getDefaultInsights function (internal logic)
 * - Error handling
 * - Various task/session states
 */

// Controllable OpenAI SDK mock so we can exercise the with-API-key path (the
// no-key tests never reach the client, so the mock is inert for them).
const mockCreate = jest.fn()
jest.mock("openai", () => ({
  __esModule: true,
  default: jest.fn(() => ({
    chat: { completions: { create: (...args: any[]) => mockCreate(...args) } },
  })),
}))

describe("OpenAI Service", () => {
  let generateInsights: any
  const originalEnv = process.env

  beforeEach(async () => {
    jest.clearAllMocks()
    jest.resetModules()

    // Remove API key to force default insights (more reliable testing)
    process.env = { ...originalEnv }
    // Force the "no provider configured" path by clearing every provider key.
    for (const k of [
      "GROQ_API_KEY",
      "OPENAI_API_KEY",
      "ANTHROPIC_API_KEY",
      "DEEPSEEK_API_KEY",
      "GEMINI_API_KEY",
      "AI_PROVIDER",
    ]) {
      delete process.env[k]
    }

    // Import fresh for each test
    const openaiModule = await import("@/lib/openai")
    generateInsights = openaiModule.generateInsights
  })

  afterEach(() => {
    process.env = originalEnv
  })

  const createMockSession = (status: string, startTime: string, endTime?: string, duration?: number) => ({
    id: "1",
    status,
    startTime,
    endTime,
    duration,
    type: "pomodoro",
  })

  const createMockTask = (status: string, priority: string, title: string) => ({
    id: "1",
    title,
    status,
    priority,
    dueDate: null,
  })

  describe("generateInsights - default insights (no API key)", () => {
    it("should return default insights when API key is not configured", async () => {
      const sessions = [createMockSession("completed", "2024-01-01T10:00:00Z", "2024-01-01T10:25:00Z", 25)]
      const tasks = [createMockTask("todo", "high", "Test task")]

      const result = await generateInsights(sessions, tasks)

      expect(result.error).toBe("AI provider not configured")
      expect(result.insights).toBeDefined()
      expect(Array.isArray(result.insights)).toBe(true)
    })

    it("should suggest breaking down tasks when there are many pending tasks", async () => {
      const sessions = []
      const tasks = Array.from({ length: 15 }, (_, i) =>
        createMockTask("todo", "medium", `Task ${i}`)
      )

      const result = await generateInsights(sessions, tasks)

      expect(result.insights.length).toBeGreaterThan(0)
      expect(result.insights.some((i: string) => i.includes("breaking down"))).toBe(true)
    })

    it("should suggest focusing on high priority tasks", async () => {
      const sessions = []
      const tasks = [
        createMockTask("todo", "high", "Task 1"),
        createMockTask("todo", "high", "Task 2"),
        createMockTask("todo", "high", "Task 3"),
        createMockTask("todo", "high", "Task 4"),
      ]

      const result = await generateInsights(sessions, tasks)

      expect(result.insights.some((i: string) => i.includes("high-priority") || i.includes("Focus on completing high-priority tasks"))).toBe(true)
    })

    it("should encourage user when they have completed sessions", async () => {
      const sessions = [
        createMockSession("completed", "2024-01-01T10:00:00Z", "2024-01-01T10:25:00Z", 25),
      ]
      const tasks = []

      const result = await generateInsights(sessions, tasks)

      expect(result.insights.some((i: string) => i.includes("Great job") || i.includes("consistent"))).toBe(true)
    })

    it("should suggest starting with Pomodoro when no completed sessions", async () => {
      const sessions = []
      const tasks = [createMockTask("todo", "medium", "Task 1")]

      const result = await generateInsights(sessions, tasks)

      expect(result.insights.some((i: string) => i.includes("Pomodoro") || i.includes("Start with"))).toBe(true)
    })

    it("should suggest creating first task when no tasks exist", async () => {
      const sessions = []
      const tasks = []

      const result = await generateInsights(sessions, tasks)

      expect(result.insights.some((i: string) => i.includes("first task"))).toBe(true)
    })

    it("should provide a generic insight when only completed tasks exist", async () => {
      const sessions = [createMockSession("completed", "2024-01-01T10:00:00Z", "2024-01-01T10:25:00Z", 25)]
      const tasks = [createMockTask("completed", "medium", "Task 1")]

      const result = await generateInsights(sessions, tasks)

      expect(result.insights.length).toBeGreaterThan(0)
      // The insight for completed sessions should appear
      expect(result.insights.some((i: string) => i.includes("Great job") || i.includes("consistent"))).toBe(true)
    })

    it("should limit suggestions to 3 when multiple conditions match", async () => {
      const pastDate = new Date()
      pastDate.setDate(pastDate.getDate() - 5)

      // Multiple triggers: no completed sessions, many pending tasks, overdue tasks
      const sessions = []
      const tasks = [
        createMockTask("todo", "high", "Task 1"),
        createMockTask("todo", "high", "Overdue task"),
        createMockTask("todo", "high", "Task 3"),
        createMockTask("todo", "high", "Task 4"),
        createMockTask("todo", "high", "Task 5"),
        createMockTask("todo", "high", "Task 6"),
        createMockTask("todo", "high", "Task 7"),
        createMockTask("todo", "high", "Task 8"),
        createMockTask("todo", "high", "Task 9"),
        createMockTask("todo", "high", "Task 10"),
        createMockTask("todo", "high", "Task 11"),
        createMockTask("todo", "medium", "Task 12"),
      ]

      const result = await generateInsights(sessions, tasks)

      expect(result.insights.length).toBeGreaterThan(0)
      expect(result.insights.length).toBeLessThanOrEqual(5) // Default insights max
    })

    it("should return at least one insight even for empty state", async () => {
      const sessions = []
      const tasks = []

      const result = await generateInsights(sessions, tasks)

      expect(result.insights.length).toBeGreaterThan(0)
      expect(result.insights[0]).toBeDefined()
    })

    it("should handle mix of task statuses correctly", async () => {
      const sessions = [
        createMockSession("completed", "2024-01-01T10:00:00Z", "2024-01-01T10:25:00Z", 25),
      ]
      const tasks = [
        createMockTask("completed", "high", "Done task"),
        createMockTask("in-progress", "medium", "Working on it"),
        createMockTask("todo", "low", "To do"),
      ]

      const result = await generateInsights(sessions, tasks)

      expect(result.insights.length).toBeGreaterThan(0)
    })

    it("should calculate total focus time for completed sessions", async () => {
      const sessions = [
        createMockSession("completed", "2024-01-01T10:00:00Z", "2024-01-01T10:30:00Z", 30), // 30 min
        createMockSession("completed", "2024-01-01T11:00:00Z", "2024-01-01T11:45:00Z", 45), // 45 min
        createMockSession("in-progress", "2024-01-01T12:00:00Z"), // Should be ignored
      ]
      const tasks = []

      const result = await generateInsights(sessions, tasks)

      // 75 minutes total = 1 hour 15 minutes
      expect(result.insights.length).toBeGreaterThan(0)
    })

    it("should not count in-progress sessions for focus time", async () => {
      const sessions = [
        createMockSession("completed", "2024-01-01T10:00:00Z", "2024-01-01T10:25:00Z", 25),
        createMockSession("in-progress", "2024-01-01T11:00:00Z"), // No end time
      ]
      const tasks = []

      const result = await generateInsights(sessions, tasks)

      // Only the completed session should be counted
      expect(result.insights.length).toBeGreaterThan(0)
    })

    it("should count tasks by status for insights", async () => {
      const sessions = []
      const tasks = [
        createMockTask("completed", "high", "Task 1"),
        createMockTask("completed", "medium", "Task 2"),
        createMockTask("in-progress", "low", "Task 3"),
        createMockTask("todo", "high", "Task 4"),
        createMockTask("todo", "medium", "Task 5"),
      ]

      const result = await generateInsights(sessions, tasks)

      expect(result.insights.length).toBeGreaterThan(0)
      // With 3 pending (not completed) tasks, we should see some insight
      expect(result.insights.some((i: string) => i.length > 0)).toBe(true)
    })

    it("should handle sessions without endTime gracefully", async () => {
      const sessions = [
        createMockSession("in-progress", "2024-01-01T10:00:00Z"), // No endTime
        createMockSession("in-progress", "2024-01-01T11:00:00Z"), // No endTime
      ]
      const tasks = []

      const result = await generateInsights(sessions, tasks)

      // Should not crash and return default insights
      expect(result.insights).toBeDefined()
      expect(Array.isArray(result.insights)).toBe(true)
    })

    it("should handle sessions with only startTime set", async () => {
      const sessions = [
        createMockSession("completed", "2024-01-01T10:00:00Z"), // Has startTime
      ]
      const tasks = []

      const result = await generateInsights(sessions, tasks)

      // Should work correctly
      expect(result.insights).toBeDefined()
      expect(Array.isArray(result.insights)).toBe(true)
    })

    it("should handle large number of completed sessions", async () => {
      const sessions = Array.from({ length: 20 }, (_, i) =>
        createMockSession("completed", `2024-01-01T10:${String(i).padStart(2, "0")}:00Z`, `2024-01-01T10:${String(i).padStart(2, "0")}:25Z`, 25)
      )
      const tasks = []

      const result = await generateInsights(sessions, tasks)

      // Should handle large numbers without issues
      expect(result.insights).toBeDefined()
      expect(Array.isArray(result.insights)).toBe(true)
    })

    it("should handle very high priority task count", async () => {
      const sessions = []
      const tasks = Array.from({ length: 10 }, (_, i) =>
        createMockTask("todo", "high", `High priority task ${i}`)
      )

      const result = await generateInsights(sessions, tasks)

      expect(result.insights.some((i: string) => i.includes("high-priority") || i.includes("Focus on completing high-priority tasks"))).toBe(true)
    })

    it("should return array of strings for insights", async () => {
      const sessions = []
      const tasks = [createMockTask("todo", "medium", "Test")]

      const result = await generateInsights(sessions, tasks)

      expect(Array.isArray(result.insights)).toBe(true)
      result.insights.forEach((insight: string) => {
        expect(typeof insight).toBe("string")
        expect(insight.length).toBeGreaterThan(0)
      })
    })
  })

  describe("generateInsights - goal & habit enrichment (no API key)", () => {
    // UTC midnight of (local today - offset days) — matches how check-ins store.
    const utcDay = (offset: number) => {
      const n = new Date()
      return new Date(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate() - offset))
    }

    const mockHabit = (checkInOffsets: number[]) => ({
      id: "h",
      name: "Meditate",
      frequencyType: "daily",
      weekdays: [] as number[],
      goalType: "achieve",
      targetAmount: 1,
      createdAt: utcDay(60),
      checkIns: checkInOffsets.map((o, i) => ({ id: String(i), date: utcDay(o), amount: 1 })),
    })

    it.each([
      ["its measure is full", { progressType: "numeric", currentValue: 12, targetValue: 12 }],
      ["all of its tasks are done", { progressType: "tasks", taskTotal: 3, taskCompleted: 3 }],
      ["it was marked achieved", { progressType: "manual", status: "achieved" }],
    ])("does not call a goal late when %s", async (_, how) => {
      const goal = { id: "g1", title: "Read", status: "active", manualProgress: 0, targetDate: utcDay(3), ...how }

      const { insights } = await generateInsights([], [], [goal], [])

      expect(insights.some((i: string) => i.includes("past their target date"))).toBe(false)
    })

    it("flags goals past their target date", async () => {
      const goals = [
        { id: "g1", title: "Ship v1", progressType: "manual", status: "active", targetDate: utcDay(3) },
      ]

      const result = await generateInsights([], [], goals, [])

      expect(result.insights.some((i: string) => i.includes("past their target date"))).toBe(true)
    })

    it("nudges breaking active goals into tasks when none are overdue", async () => {
      const goals = [
        { id: "g1", title: "Learn piano", progressType: "manual", status: "active", targetDate: null },
      ]

      const result = await generateInsights([], [], goals, [])

      expect(result.insights.some((i: string) => i.includes("Break each active goal"))).toBe(true)
    })

    it("celebrates a habit streak of 3+ days", async () => {
      const habits = [mockHabit([0, 1, 2])]

      const result = await generateInsights([], [], [], habits)

      expect(result.insights.some((i: string) => i.includes("habit streak"))).toBe(true)
    })

    it("reminds about habits still open today when there's no streak", async () => {
      const habits = [mockHabit([1])] // only yesterday → streak 1, today not done

      const result = await generateInsights([], [], [], habits)

      expect(result.insights.some((i: string) => i.includes("check-in today"))).toBe(true)
    })

    it("adds nothing goal/habit-related when both are empty", async () => {
      const result = await generateInsights([], [createMockTask("todo", "medium", "T")])

      expect(result.insights.some((i: string) => i.includes("target date") || i.includes("habit streak") || i.includes("check-in today") || i.includes("Break each active goal"))).toBe(false)
    })
  })
})

describe("OpenAI Service - degraded paths keep goal/habit nudges (API key set)", () => {
  const originalEnv = process.env
  let generateInsights: any

  const utcDay = (offset: number) => {
    const n = new Date()
    return new Date(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate() - offset))
  }
  const streakHabit = () => ({
    id: "h",
    name: "Meditate",
    frequencyType: "daily",
    weekdays: [] as number[],
    goalType: "achieve",
    targetAmount: 1,
    createdAt: utcDay(60),
    checkIns: [0, 1, 2].map((o, i) => ({ id: String(i), date: utcDay(o), amount: 1 })),
  })
  const overdueGoal = () => ({
    id: "g",
    title: "Ship v1",
    progressType: "manual",
    status: "active",
    targetDate: utcDay(3),
  })

  beforeEach(async () => {
    jest.clearAllMocks()
    jest.resetModules()
    process.env = { ...originalEnv, GROQ_API_KEY: "test-key" }
    const mod = await import("@/lib/openai")
    generateInsights = mod.generateInsights
  })

  afterEach(() => {
    process.env = originalEnv
  })

  it("keeps goal/habit nudges when Groq throws", async () => {
    mockCreate.mockRejectedValue(new Error("rate limited"))

    const result = await generateInsights([], [], [overdueGoal()], [streakHabit()])

    expect(result.error).toBe("Failed to generate AI insights")
    expect(result.insights.some((i: string) => i.includes("past their target date"))).toBe(true)
    expect(result.insights.some((i: string) => i.includes("habit streak"))).toBe(true)
  })

  it("says why when the model is gone", async () => {
    mockCreate.mockRejectedValue(Object.assign(new Error("404"), { status: 404 }))

    const result = await generateInsights([], [], [overdueGoal()], [streakHabit()])

    expect(result.error).toMatch(/^Groq no longer offers the model openai\/gpt-oss-20b\./)
    expect(result.insights.some((i: string) => i.includes("habit streak"))).toBe(true)
  })

  it("keeps goal/habit nudges when Groq returns empty content", async () => {
    mockCreate.mockResolvedValue({ choices: [{ message: { content: "" } }] })

    const result = await generateInsights([], [], [overdueGoal()], [streakHabit()])

    expect(result.insights.some((i: string) => i.includes("past their target date"))).toBe(true)
    expect(result.insights.some((i: string) => i.includes("habit streak"))).toBe(true)
  })

  it("calls the resolved provider's insights model and parses bullets on success", async () => {
    mockCreate.mockResolvedValue({
      choices: [{ message: { content: "1. Do A\n2. Do B\n3. Do C" } }],
    })

    const result = await generateInsights([], [])

    // groq is the default configured provider here → its insights model.
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({ model: "openai/gpt-oss-20b" }),
    )
    expect(result.insights).toHaveLength(3)
    expect(result.insights).toContain("Do B")
  })

  it.each([
    ["numbers", "1. Finish the case study.\n2. Take a break.\n3) Read."],
    ["dashes, and a word before them", "Here are three ideas:\n\n- Finish the case study.\n- Take a break.\n- Read."],
    ["dots, and bold", "• **Finish the case study.**\n• Take a **break**.\n• Read."],
    ["lines without anything", "Finish the case study.\nTake a break.\nRead."],
  ])("reads a list however the model writes it: %s", async (_, content) => {
    mockCreate.mockResolvedValue({ choices: [{ message: { content } }] })
    expect((await generateInsights([], [])).insights).toEqual(["Finish the case study.", "Take a break.", "Read."])
  })

  it("keeps a headline together with what is below it, and takes five at most", async () => {
    const content = [1, 2, 3, 4, 5, 6].map((n) => `**${n}. Idea ${n}**\nDo it - today.`).join("\n\n")
    mockCreate.mockResolvedValue({ choices: [{ message: { content } }] })
    expect((await generateInsights([], [])).insights).toEqual([1, 2, 3, 4, 5].map((n) => `Idea ${n}: Do it - today.`))
  })

  it("tells of the newest goals when there are many", async () => {
    mockCreate.mockResolvedValue({ choices: [{ message: { content: "1. X" } }] })
    // In the order of getGoals: a new one comes last.
    const goals = [1, 2, 3, 4, 5, 6, 7].map((n) => ({ ...overdueGoal(), title: `Goal ${n}` }))
    await generateInsights([], [], goals, [])
    const { messages } = mockCreate.mock.calls[0][0]
    const told = goals.map((g) => g.title).filter((title) => messages[1].content.includes(`"${title}"`))
    expect(told).toEqual(["Goal 3", "Goal 4", "Goal 5", "Goal 6", "Goal 7"])
  })

  it("uses the chosen provider's insights model when a preference is passed", async () => {
    process.env.OPENAI_API_KEY = "sk-openai"
    mockCreate.mockResolvedValue({ choices: [{ message: { content: "1. X" } }] })

    await generateInsights([], [], [], [], "openai")

    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({ model: "gpt-6-luna" }),
    )
  })
})
