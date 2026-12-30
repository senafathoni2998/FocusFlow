/**
 * Unit tests for src/app/actions/tasks.ts
 *
 * Tests cover:
 * - createTask with authentication
 * - createTask with Zod validation
 * - updateTask with ownership verification
 * - deleteTask with ownership verification
 * - getTasks with and without userId
 * - reorderTask with status and order updates
 * - Error handling for all functions
 * - Path revalidation
 */

import { revalidatePath } from "next/cache"
import { ZodError } from "zod"

// Mock dependencies
jest.mock("@/lib/prisma", () => ({
  prisma: {
    task: {
      create: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      findMany: jest.fn(),
      updateMany: jest.fn(),
      aggregate: jest.fn(),
    },
    recurrenceRule: {
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    list: { findFirst: jest.fn() },
    goal: { findFirst: jest.fn() },
    focusSession: { findMany: jest.fn() },
    tombstone: { upsert: jest.fn() },
    $transaction: jest.fn(),
  },
}))

jest.mock("@/lib/auth", () => ({
  auth: jest.fn(),
}))

jest.mock("next/cache", () => ({
  revalidatePath: jest.fn(),
}))

import {
  createTask, updateTask, deleteTask, getTasks, reorderTask, renumberTasks, completeTask, undoCompleteTask, moveTasks,
} from "@/app/actions/tasks"
import { prisma } from "@/lib/prisma"
import { auth } from "@/lib/auth"

const mockPrisma = prisma as jest.Mocked<typeof prisma>
const mockAuth = auth as jest.MockedFunction<typeof auth>
const mockRevalidatePath = revalidatePath as jest.MockedFunction<typeof revalidatePath>

/** So many different reminders. */
const days = (n: number) =>
  Array.from({ length: n }, (_, i) => new Date(Date.UTC(2026, 6, 1 + i)).toISOString())

describe("Task Actions", () => {
  const mockUser = { id: "user-123", email: "test@example.com", name: "Test User" }
  const mockSession = { user: mockUser } as any

  beforeEach(() => {
    jest.clearAllMocks()
    // Default: no existing tasks, so createTask seeds order = 10.
    ;(mockPrisma.task.aggregate as jest.Mock).mockResolvedValue({ _max: { order: null } })
    // getTasks derives actualMin from completed pomodoro sessions — default none.
    ;(mockPrisma.focusSession.findMany as jest.Mock).mockResolvedValue([])
    // Mock console methods to avoid noise in tests
    jest.spyOn(console, "log").mockImplementation(() => {})
    jest.spyOn(console, "error").mockImplementation(() => {})
  })

  afterEach(() => {
    jest.restoreAllMocks()
  })

  describe("createTask", () => {
    it("should return unauthorized when no session exists", async () => {
      mockAuth.mockResolvedValue(null)

      const result = await createTask({ title: "New Task" })

      expect(result).toEqual({ error: "Unauthorized" })
      expect(mockPrisma.task.create).not.toHaveBeenCalled()
    })

    it("should return unauthorized when session has no user", async () => {
      mockAuth.mockResolvedValue({} as any)

      const result = await createTask({ title: "New Task" })

      expect(result).toEqual({ error: "Unauthorized" })
    })

    it("should create a task with valid data", async () => {
      mockAuth.mockResolvedValue(mockSession)
      const newTask = {
        id: "task-1",
        title: "New Task",
        description: "Task description",
        priority: "high" as const,
        dueDate: new Date(2024, 11, 31),
        userId: "user-123"
      }
      mockPrisma.task.create.mockResolvedValue(newTask)

      const result = await createTask({
        title: "New Task",
        description: "Task description",
        priority: "high",
        dueDate: "2024-12-31"
      })

      expect(mockPrisma.task.create).toHaveBeenCalledWith({
        include: expect.anything(), // what the answer holds
        data: {
          title: "New Task",
          description: "Task description",
          priority: "high",
          priorityRank: 3,
          // Parsed as LOCAL midnight (not UTC) — the timezone-correctness fix.
          dueDate: new Date(2024, 11, 31),
          startDate: null,
          isAllDay: true,
          timeEstimateMin: undefined,
          estimatedPomos: undefined,
          parentTaskId: undefined,
          order: 10,
          userId: "user-123"
        }
      })
      expect(result).toMatchObject({ success: true, task: { id: "task-1", dueDate: "2024-12-31" } })
    })

    it("should create task with default medium priority", async () => {
      mockAuth.mockResolvedValue(mockSession)
      const newTask = {
        id: "task-1",
        title: "New Task",
        priority: "medium" as const,
        userId: "user-123"
      }
      mockPrisma.task.create.mockResolvedValue(newTask)

      await createTask({ title: "New Task" })

      expect(mockPrisma.task.create).toHaveBeenCalledWith({
        include: expect.anything(), // what the answer holds
        data: expect.objectContaining({
          priority: "medium"
        })
      })
    })

    it("should handle null due date", async () => {
      mockAuth.mockResolvedValue(mockSession)
      const newTask = {
        id: "task-1",
        title: "New Task",
        priority: "medium" as const,
        dueDate: null,
        userId: "user-123"
      }
      mockPrisma.task.create.mockResolvedValue(newTask)

      await createTask({ title: "New Task", dueDate: undefined })

      expect(mockPrisma.task.create).toHaveBeenCalledWith({
        include: expect.anything(), // what the answer holds
        data: expect.objectContaining({
          dueDate: null
        })
      })
    })

    it("should validate title is required", async () => {
      mockAuth.mockResolvedValue(mockSession)

      const result = await createTask({ title: "" })

      expect(result).toEqual({
        error: "Invalid input",
        details: expect.any(Array)
      })
    })

    it("should validate priority enum", async () => {
      mockAuth.mockResolvedValue(mockSession)

      const result = await createTask({
        title: "Test",
        priority: "invalid"
      } as any)

      expect(result).toEqual({
        error: "Invalid input",
        details: expect.any(Array)
      })
    })

    it("should revalidate paths after creating task", async () => {
      mockAuth.mockResolvedValue(mockSession)
      mockPrisma.task.create.mockResolvedValue({
        id: "task-1",
        title: "New Task",
        priority: "medium",
        userId: "user-123"
      })

      await createTask({ title: "New Task" })

      expect(mockRevalidatePath).toHaveBeenCalledWith("/tasks")
      expect(mockRevalidatePath).toHaveBeenCalledWith("/dashboard")
    })

    it("should return error on create failure", async () => {
      mockAuth.mockResolvedValue(mockSession)
      mockPrisma.task.create.mockRejectedValue(new Error("Database error"))

      const result = await createTask({ title: "New Task" })

      expect(result).toEqual({ error: "Failed to create task" })
    })

    it("should handle optional description", async () => {
      mockAuth.mockResolvedValue(mockSession)
      mockPrisma.task.create.mockResolvedValue({
        id: "task-1",
        title: "Task without description",
        priority: "medium",
        userId: "user-123"
      })

      await createTask({ title: "Task without description" })

      expect(mockPrisma.task.create).toHaveBeenCalledWith({
        include: expect.anything(), // what the answer holds
        data: expect.objectContaining({
          title: "Task without description",
          description: undefined
        })
      })
    })

    it("should sync priorityRank from priority", async () => {
      mockAuth.mockResolvedValue(mockSession)
      mockPrisma.task.create.mockResolvedValue({ id: "task-1" } as any)

      await createTask({ title: "T", priority: "low" })

      expect(mockPrisma.task.create).toHaveBeenCalledWith({
        include: expect.anything(), // what the answer holds
        data: expect.objectContaining({ priority: "low", priorityRank: 1 }),
      })
    })

    it("rejects a goal the user does not own", async () => {
      mockAuth.mockResolvedValue(mockSession)
      ;(mockPrisma.goal.findFirst as jest.Mock).mockResolvedValue(null)

      const res = await createTask({ title: "T", goalId: "g-x" })

      expect(res).toEqual({ error: "Goal not found" })
      expect(mockPrisma.task.create).not.toHaveBeenCalled()
    })

    it("sets goalId when the goal is owned", async () => {
      mockAuth.mockResolvedValue(mockSession)
      ;(mockPrisma.goal.findFirst as jest.Mock).mockResolvedValue({ id: "g1" })
      mockPrisma.task.create.mockResolvedValue({ id: "task-1" } as any)

      await createTask({ title: "T", goalId: "g1" })

      expect(mockPrisma.goal.findFirst).toHaveBeenCalledWith({
        where: { id: "g1", userId: "user-123" },
        select: { id: true },
      })
      expect(mockPrisma.task.create).toHaveBeenCalledWith({
        include: expect.anything(), // what the answer holds
        data: expect.objectContaining({ goalId: "g1" }),
      })
      // Task mutations revalidate /goals so derived goal progress stays fresh.
      expect(mockRevalidatePath).toHaveBeenCalledWith("/goals")
    })

    it("creates nested reminders from datetime strings (dropping invalid ones)", async () => {
      mockAuth.mockResolvedValue(mockSession)
      mockPrisma.task.create.mockResolvedValue({ id: "task-1" } as any)
      await createTask({ title: "T", reminders: ["2026-07-10T14:30", "not-a-date"] })
      const data = (mockPrisma.task.create as jest.Mock).mock.calls[0][0].data
      expect(data.reminders.create).toHaveLength(1)
      expect(data.reminders.create[0].triggerAt).toBeInstanceOf(Date)
      expect(data.reminders.create[0].userId).toBe("user-123")
    })

    it("omits reminders entirely when none are valid", async () => {
      mockAuth.mockResolvedValue(mockSession)
      mockPrisma.task.create.mockResolvedValue({ id: "task-1" } as any)
      await createTask({ title: "T", reminders: ["nope"] })
      expect((mockPrisma.task.create as jest.Mock).mock.calls[0][0].data.reminders).toBeUndefined()
    })

    it("says so when a tag is too long, and saves nothing", async () => {
      mockAuth.mockResolvedValue(mockSession)
      expect(await createTask({ title: "T", tags: ["work", "x".repeat(51)], recurrence: "daily" })).toEqual({
        error: "A tag can have at most 50 characters.",
      })
      expect(mockPrisma.task.create).not.toHaveBeenCalled()
      expect(mockPrisma.recurrenceRule.create).not.toHaveBeenCalled()
    })

    it("says so when there are more reminders than a task can have", async () => {
      mockAuth.mockResolvedValue(mockSession)
      mockPrisma.task.create.mockResolvedValue({ id: "task-1" } as any)
      expect(await createTask({ title: "T", reminders: days(21), recurrence: "daily" })).toEqual({
        error: "A task can have at most 20 reminders.",
      })
      expect(mockPrisma.task.create).not.toHaveBeenCalled()
      expect(mockPrisma.recurrenceRule.create).not.toHaveBeenCalled()

      // The same time twice is one reminder.
      await createTask({ title: "T", reminders: [...days(20), days(1)[0]] })
      expect((mockPrisma.task.create as jest.Mock).mock.calls[0][0].data.reminders.create).toHaveLength(20)
    })

    it("dedupes reminders that resolve to the same instant", async () => {
      mockAuth.mockResolvedValue(mockSession)
      mockPrisma.task.create.mockResolvedValue({ id: "task-1" } as any)
      await createTask({ title: "T", reminders: ["2026-07-10T14:30", "2026-07-10T14:30:00"] })
      expect((mockPrisma.task.create as jest.Mock).mock.calls[0][0].data.reminders.create).toHaveLength(1)
    })

    it("stores the anchorDate when creating a recurring task", async () => {
      mockAuth.mockResolvedValue(mockSession)
      ;(mockPrisma.recurrenceRule.create as jest.Mock).mockResolvedValue({ id: "r1" })
      mockPrisma.task.create.mockResolvedValue({ id: "task-1" } as any)

      await createTask({ title: "Pay rent", dueDate: "2026-01-31", recurrence: "monthly" })

      expect(mockPrisma.recurrenceRule.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            freq: "monthly",
            anchorMode: "due",
            anchorDate: new Date(2026, 0, 31),
          }),
        })
      )
    })
  })

  describe("updateTask", () => {
    it("should return unauthorized when no session exists", async () => {
      mockAuth.mockResolvedValue(null)

      const result = await updateTask("task-1", { title: "Updated" })

      expect(result).toEqual({ error: "Unauthorized" })
    })

    it("says so when there are more reminders than a task can have, and leaves those it has", async () => {
      mockAuth.mockResolvedValue(mockSession)
      ;(mockPrisma.task.findFirst as jest.Mock).mockResolvedValue({ id: "task-1", reminders: [] })
      expect(await updateTask("task-1", { reminders: days(21) })).toEqual({
        error: "A task can have at most 20 reminders.",
      })
      expect(mockPrisma.task.update).not.toHaveBeenCalled()
    })

    it("says so when a tag is too long, and leaves those the task has", async () => {
      mockAuth.mockResolvedValue(mockSession)
      ;(mockPrisma.task.findFirst as jest.Mock).mockResolvedValue({ id: "task-1", reminders: [] })
      expect(await updateTask("task-1", { tags: ["work", "x".repeat(51)] })).toEqual({
        error: "A tag can have at most 50 characters.",
      })
      expect(mockPrisma.task.update).not.toHaveBeenCalled()
    })

    it("diffs reminders: creates only new instants, leaving unchanged ones alone", async () => {
      mockAuth.mockResolvedValue(mockSession)
      ;(mockPrisma.task.findFirst as jest.Mock).mockResolvedValue({
        id: "task-1",
        userId: "user-123",
        reminders: [{ id: "rem-keep", triggerAt: new Date("2026-07-10T14:30") }],
      })
      mockPrisma.task.update.mockResolvedValue({ id: "task-1" } as any)
      // Keep the existing 14:30 reminder, add a new one.
      await updateTask("task-1", { reminders: ["2026-07-10T14:30", "2026-07-11T09:00"] })
      const data = (mockPrisma.task.update as jest.Mock).mock.calls[0][0].data
      expect(data.reminders.deleteMany).toBeUndefined() // nothing removed
      expect(data.reminders.create).toHaveLength(1) // only the new instant
      expect(data.reminders.create[0].triggerAt.getTime()).toBe(
        new Date("2026-07-11T09:00").getTime()
      )
    })

    it("diffs reminders: deletes only the removed ones by id", async () => {
      mockAuth.mockResolvedValue(mockSession)
      ;(mockPrisma.task.findFirst as jest.Mock).mockResolvedValue({
        id: "task-1",
        userId: "user-123",
        reminders: [
          { id: "rem-a", triggerAt: new Date("2026-07-10T14:30") },
          { id: "rem-b", triggerAt: new Date("2026-07-11T09:00") },
        ],
      })
      mockPrisma.task.update.mockResolvedValue({ id: "task-1" } as any)
      await updateTask("task-1", { reminders: ["2026-07-10T14:30"] }) // drop rem-b
      const data = (mockPrisma.task.update as jest.Mock).mock.calls[0][0].data
      expect(data.reminders.deleteMany).toEqual({ id: { in: ["rem-b"] } })
      expect(data.reminders.create).toBeUndefined()
    })

    it("diffs reminders: an edited time deletes the old row and creates the new instant", async () => {
      mockAuth.mockResolvedValue(mockSession)
      ;(mockPrisma.task.findFirst as jest.Mock).mockResolvedValue({
        id: "task-1",
        userId: "user-123",
        reminders: [{ id: "rem-a", triggerAt: new Date("2026-07-10T14:30") }],
      })
      mockPrisma.task.update.mockResolvedValue({ id: "task-1" } as any)
      await updateTask("task-1", { reminders: ["2026-07-10T15:00"] }) // moved 14:30 → 15:00
      const data = (mockPrisma.task.update as jest.Mock).mock.calls[0][0].data
      expect(data.reminders.deleteMany).toEqual({ id: { in: ["rem-a"] } })
      expect(data.reminders.create).toHaveLength(1)
      expect(data.reminders.create[0].triggerAt.getTime()).toBe(
        new Date("2026-07-10T15:00").getTime()
      )
    })

    it("diffs reminders: leaves the relation untouched when the set is unchanged (no re-fire)", async () => {
      mockAuth.mockResolvedValue(mockSession)
      ;(mockPrisma.task.findFirst as jest.Mock).mockResolvedValue({
        id: "task-1",
        userId: "user-123",
        reminders: [{ id: "rem-a", triggerAt: new Date("2026-07-10T14:30") }],
      })
      mockPrisma.task.update.mockResolvedValue({ id: "task-1" } as any)
      await updateTask("task-1", { reminders: ["2026-07-10T14:30"] })
      const data = (mockPrisma.task.update as jest.Mock).mock.calls[0][0].data
      // No writes to the relation → the existing row's dispatchedAt survives.
      expect(data.reminders).toBeUndefined()
    })

    it("should return error when task not found", async () => {
      mockAuth.mockResolvedValue(mockSession)
      mockPrisma.task.findFirst.mockResolvedValue(null)

      const result = await updateTask("task-1", { title: "Updated" })

      expect(result).toEqual({ error: "Task not found" })
    })

    it("should update task title", async () => {
      mockAuth.mockResolvedValue(mockSession)
      const existingTask = {
        id: "task-1",
        userId: "user-123",
        title: "Old Title"
      }
      mockPrisma.task.findFirst.mockResolvedValue(existingTask)
      const updatedTask = { ...existingTask, title: "New Title" }
      mockPrisma.task.update.mockResolvedValue(updatedTask)

      const result = await updateTask("task-1", { title: "New Title" })

      expect(mockPrisma.task.update).toHaveBeenCalledWith({
        include: expect.anything(), // what the answer holds
        where: { id: "task-1" },
        data: { title: "New Title" }
      })
      expect(result).toMatchObject({ success: true, task: { id: "task-1", title: "New Title" } })
    })

    it("should update task description", async () => {
      mockAuth.mockResolvedValue(mockSession)
      const existingTask = {
        id: "task-1",
        userId: "user-123",
        title: "Task"
      }
      mockPrisma.task.findFirst.mockResolvedValue(existingTask)
      const updatedTask = { ...existingTask, description: "New description" }
      mockPrisma.task.update.mockResolvedValue(updatedTask)

      await updateTask("task-1", { description: "New description" })

      expect(mockPrisma.task.update).toHaveBeenCalledWith({
        include: expect.anything(), // what the answer holds
        where: { id: "task-1" },
        data: { description: "New description" }
      })
    })

    it("should update task status", async () => {
      mockAuth.mockResolvedValue(mockSession)
      const existingTask = {
        id: "task-1",
        userId: "user-123",
        status: "todo"
      }
      mockPrisma.task.findFirst.mockResolvedValue(existingTask)
      const updatedTask = { ...existingTask, status: "in-progress" }
      mockPrisma.task.update.mockResolvedValue(updatedTask)

      await updateTask("task-1", { status: "in-progress" })

      expect(mockPrisma.task.update).toHaveBeenCalledWith({
        include: expect.anything(), // what the answer holds
        where: { id: "task-1" },
        data: { status: "in-progress", completedAt: null }
      })
    })

    it("should update task priority", async () => {
      mockAuth.mockResolvedValue(mockSession)
      const existingTask = {
        id: "task-1",
        userId: "user-123",
        priority: "low"
      }
      mockPrisma.task.findFirst.mockResolvedValue(existingTask)
      const updatedTask = { ...existingTask, priority: "high" }
      mockPrisma.task.update.mockResolvedValue(updatedTask)

      await updateTask("task-1", { priority: "high" })

      expect(mockPrisma.task.update).toHaveBeenCalledWith({
        include: expect.anything(), // what the answer holds
        where: { id: "task-1" },
        data: { priority: "high", priorityRank: 3 }
      })
    })

    it("should stamp completedAt when status becomes completed", async () => {
      mockAuth.mockResolvedValue(mockSession)
      mockPrisma.task.findFirst.mockResolvedValue({
        id: "task-1",
        userId: "user-123",
        status: "todo",
        completedAt: null,
      } as any)
      mockPrisma.task.update.mockResolvedValue({ id: "task-1" } as any)

      await updateTask("task-1", { status: "completed" })

      const call = mockPrisma.task.update.mock.calls[0][0] as any
      expect(call.data.status).toBe("completed")
      expect(call.data.completedAt).toBeInstanceOf(Date)
    })

    it("should update task due date", async () => {
      mockAuth.mockResolvedValue(mockSession)
      const existingTask = {
        id: "task-1",
        userId: "user-123"
      }
      mockPrisma.task.findFirst.mockResolvedValue(existingTask)
      const newDueDate = new Date(2024, 11, 31)
      mockPrisma.task.update.mockResolvedValue({ ...existingTask, dueDate: newDueDate })

      await updateTask("task-1", { dueDate: "2024-12-31" })

      expect(mockPrisma.task.update).toHaveBeenCalledWith({
        include: expect.anything(), // what the answer holds
        where: { id: "task-1" },
        data: { dueDate: newDueDate }
      })
    })

    it("should set due date to null when empty string", async () => {
      mockAuth.mockResolvedValue(mockSession)
      const existingTask = {
        id: "task-1",
        userId: "user-123",
        dueDate: new Date()
      }
      mockPrisma.task.findFirst.mockResolvedValue(existingTask)
      mockPrisma.task.update.mockResolvedValue({ ...existingTask, dueDate: null })

      await updateTask("task-1", { dueDate: "" })

      expect(mockPrisma.task.update).toHaveBeenCalledWith({
        include: expect.anything(), // what the answer holds
        where: { id: "task-1" },
        data: { dueDate: null }
      })
    })

    it("sets a positive time estimate and pomodoro count", async () => {
      mockAuth.mockResolvedValue(mockSession)
      mockPrisma.task.findFirst.mockResolvedValue({ id: "task-1", userId: "user-123" } as any)
      mockPrisma.task.update.mockResolvedValue({ id: "task-1" } as any)

      await updateTask("task-1", { timeEstimateMin: 90, estimatedPomos: 4 })

      const data = (mockPrisma.task.update as jest.Mock).mock.calls[0][0].data
      expect(data.timeEstimateMin).toBe(90)
      expect(data.estimatedPomos).toBe(4)
    })

    it("clears an estimate when passed null", async () => {
      mockAuth.mockResolvedValue(mockSession)
      mockPrisma.task.findFirst.mockResolvedValue({ id: "task-1", userId: "user-123" } as any)
      mockPrisma.task.update.mockResolvedValue({ id: "task-1" } as any)

      await updateTask("task-1", { timeEstimateMin: null })

      const data = (mockPrisma.task.update as jest.Mock).mock.calls[0][0].data
      expect(data.timeEstimateMin).toBeNull()
    })

    it("ignores a non-positive/invalid estimate rather than persisting garbage", async () => {
      mockAuth.mockResolvedValue(mockSession)
      mockPrisma.task.findFirst.mockResolvedValue({ id: "task-1", userId: "user-123" } as any)
      mockPrisma.task.update.mockResolvedValue({ id: "task-1" } as any)

      await updateTask("task-1", { timeEstimateMin: -5, estimatedPomos: 0 })

      const data = (mockPrisma.task.update as jest.Mock).mock.calls[0][0].data
      expect(data).not.toHaveProperty("timeEstimateMin")
      expect(data).not.toHaveProperty("estimatedPomos")
    })

    it("re-anchors recurrence when the frequency changes", async () => {
      mockAuth.mockResolvedValue(mockSession)
      ;(mockPrisma.task.findFirst as jest.Mock).mockResolvedValue({
        id: "task-1",
        userId: "user-123",
        dueDate: new Date(2026, 0, 31),
        recurrenceId: "r1",
        recurrence: { id: "r1", freq: "daily" },
      })
      mockPrisma.task.update.mockResolvedValue({ id: "task-1" } as any)

      await updateTask("task-1", { recurrence: "monthly" })

      expect(mockPrisma.recurrenceRule.update).toHaveBeenCalledWith({
        where: { id: "r1" },
        data: expect.objectContaining({ freq: "monthly", anchorDate: new Date(2026, 0, 31), completedCount: 0 }),
      })
    })

    it("re-anchors and restarts the count when the due date is rescheduled", async () => {
      mockAuth.mockResolvedValue(mockSession)
      ;(mockPrisma.task.findFirst as jest.Mock).mockResolvedValue({
        id: "task-1",
        userId: "user-123",
        dueDate: new Date(2026, 0, 15),
        recurrenceId: "r1",
        recurrence: { id: "r1", freq: "monthly" },
      })
      mockPrisma.task.update.mockResolvedValue({ id: "task-1" } as any)

      await updateTask("task-1", { dueDate: "2026-01-25", recurrence: "monthly" })

      expect(mockPrisma.recurrenceRule.update).toHaveBeenCalledWith({
        where: { id: "r1" },
        data: expect.objectContaining({ freq: "monthly", anchorDate: new Date(2026, 0, 25), completedCount: 0 }),
      })
    })

    describe("a repeating task that is on its April 30th", () => {
      beforeEach(() => {
        mockAuth.mockResolvedValue(mockSession)
        ;(mockPrisma.task.findFirst as jest.Mock).mockResolvedValue({
          id: "task-1",
          userId: "user-123",
          dueDate: new Date(2026, 3, 30),
          recurrenceId: "r1",
          recurrence: { id: "r1", freq: "monthly" }, // since January 31st, says its anchor
        })
        mockPrisma.task.update.mockResolvedValue({ id: "task-1" } as any)
      })

      it("repeats from its new date when only that is changed", async () => {
        // As by dragging it in the calendar. It went back to the old day of the month.
        await updateTask("task-1", { dueDate: "2026-04-15" })
        expect(mockPrisma.recurrenceRule.update).toHaveBeenCalledWith({
          where: { id: "r1" },
          data: expect.objectContaining({ freq: "monthly", anchorDate: new Date(2026, 3, 15), completedCount: 0 }),
        })
      })

      it.each([
        ["saved as it was", { dueDate: "2026-04-30", recurrence: "monthly" }],
        ["given another title", { title: "Pay the rent" }],
        ["given a date that is none", { dueDate: "soon" }],
      ])("keeps its schedule when it is %s", async (_, data) => {
        await updateTask("task-1", data)
        expect(mockPrisma.recurrenceRule.update).not.toHaveBeenCalled()
        expect(mockPrisma.recurrenceRule.delete).not.toHaveBeenCalled()
      })

      it("keeps a rule this version does not know, unless told to stop", async () => {
        ;(mockPrisma.task.findFirst as jest.Mock).mockResolvedValue({
          id: "task-1", recurrenceId: "r1", recurrence: { freq: "lunar" },
        })
        await updateTask("task-1", { title: "Pay the rent" })
        expect(mockPrisma.recurrenceRule.delete).not.toHaveBeenCalled()

        await updateTask("task-1", { recurrence: null })
        expect(mockPrisma.recurrenceRule.delete).toHaveBeenCalledWith({ where: { id: "r1" } })
      })
    })

    it("leaves the existing due date untouched when a non-empty date fails to parse", async () => {
      mockAuth.mockResolvedValue(mockSession)
      mockPrisma.task.findFirst.mockResolvedValue({
        id: "task-1",
        userId: "user-123",
        dueDate: new Date(2026, 4, 15),
      } as any)
      mockPrisma.task.update.mockResolvedValue({ id: "task-1" } as any)

      // e.g. the AI renders an out-of-range date ("Feb 31") — must NOT null the date.
      await updateTask("task-1", { dueDate: "2026-02-31" })

      const data = (mockPrisma.task.update as jest.Mock).mock.calls[0][0].data
      expect(data).not.toHaveProperty("dueDate")
    })

    it("should verify task ownership before update", async () => {
      mockAuth.mockResolvedValue(mockSession)
      mockPrisma.task.findFirst.mockResolvedValue(null)

      const result = await updateTask("task-1", { title: "Updated" })

      expect(mockPrisma.task.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: "task-1", userId: "user-123" } })
      )
      expect(result).toEqual({ error: "Task not found" })
    })

    it("should revalidate paths after updating task", async () => {
      mockAuth.mockResolvedValue(mockSession)
      mockPrisma.task.findFirst.mockResolvedValue({
        id: "task-1",
        userId: "user-123"
      })
      mockPrisma.task.update.mockResolvedValue({
        id: "task-1",
        title: "Updated"
      })

      await updateTask("task-1", { title: "Updated" })

      expect(mockRevalidatePath).toHaveBeenCalledWith("/tasks")
      expect(mockRevalidatePath).toHaveBeenCalledWith("/dashboard")
    })

    it("should return error on update failure", async () => {
      mockAuth.mockResolvedValue(mockSession)
      mockPrisma.task.findFirst.mockResolvedValue({
        id: "task-1",
        userId: "user-123"
      })
      mockPrisma.task.update.mockRejectedValue(new Error("Database error"))

      const result = await updateTask("task-1", { title: "Updated" })

      expect(result).toEqual({ error: "Failed to update task" })
    })

    it("leaves what says nothing as it was, and says what can't be", async () => {
      mockAuth.mockResolvedValue(mockSession)
      mockPrisma.task.findFirst.mockResolvedValue({ id: "task-1", userId: "user-123" } as never)
      mockPrisma.task.update.mockResolvedValue({ id: "task-1" } as never)

      const nothing = { title: "", status: "", priority: "", timeEstimateMin: 0, estimatedPomos: 1.5 }
      expect(await updateTask("task-1", nothing)).toMatchObject({ success: true })
      expect(mockPrisma.task.update.mock.calls[0][0].data).toEqual({})

      expect(await updateTask("task-1", { status: "finished" })).toEqual({ error: "Invalid status" })
      expect(await updateTask("task-1", { priority: "highest" })).toEqual({ error: "Invalid priority" })
      expect(mockPrisma.task.update).toHaveBeenCalledTimes(1)
    })

    it("saves the rest when the assistant sends null for a date that it has no word on", async () => {
      mockAuth.mockResolvedValue(mockSession)
      mockPrisma.task.findFirst.mockResolvedValue({ id: "task-1", userId: "user-123", dueDate: new Date(2026, 11, 28) } as never)
      mockPrisma.task.update.mockResolvedValue({ id: "task-1" } as never)

      const result = await updateTask("task-1", { title: "New name", dueDate: null, startDate: null } as never)

      expect(result).toMatchObject({ success: true })
      expect(mockPrisma.task.update.mock.calls[0][0].data).toEqual({ title: "New name" })
    })

    it("should not include undefined values in update data", async () => {
      mockAuth.mockResolvedValue(mockSession)
      const existingTask = {
        id: "task-1",
        userId: "user-123",
        title: "Original"
      }
      mockPrisma.task.findFirst.mockResolvedValue(existingTask)
      mockPrisma.task.update.mockResolvedValue(existingTask)

      await updateTask("task-1", {})

      expect(mockPrisma.task.update).toHaveBeenCalledWith({
        include: expect.anything(), // what the answer holds
        where: { id: "task-1" },
        data: {}
      })
    })
  })

  describe("deleteTask", () => {
    const theirs = (tasks: unknown[]) =>
      (mockPrisma.task.findMany as jest.Mock).mockImplementation(async ({ where }: any) => (where.id ? tasks : []))
    beforeEach(() => {
      mockAuth.mockResolvedValue(mockSession)
      theirs([{ id: "task-1", userId: "user-123" }])
      ;(mockPrisma as any).trash = { create: jest.fn().mockResolvedValue({ id: "k1" }), deleteMany: jest.fn(), findFirst: jest.fn() }
      ;(mockPrisma.recurrenceRule as any).deleteMany = jest.fn()
      ;(mockPrisma.$transaction as jest.Mock).mockImplementation((ops: unknown[]) => Promise.all(ops))
      ;(mockPrisma.task.delete as jest.Mock).mockResolvedValue({})
    })

    it("is refused without a session", async () => {
      mockAuth.mockResolvedValue(null)
      expect(await deleteTask("task-1")).toEqual({ error: "Unauthorized" })
      expect(mockPrisma.task.delete).not.toHaveBeenCalled()
    })

    it("deletes nothing that is not the user's", async () => {
      theirs([])
      expect(await deleteTask("task-1")).toEqual({ error: "Task not found" })
      expect((mockPrisma.task.findMany as jest.Mock).mock.calls[0][0].where).toEqual({ id: "task-1", userId: "user-123" })
      expect(mockPrisma.task.delete).not.toHaveBeenCalled()
    })

    it("says how to take it back", async () => {
      expect(await deleteTask("task-1")).toEqual({ success: true, trashId: "k1" })
      expect(mockPrisma.task.delete).toHaveBeenCalledWith({ where: { id: "task-1" } })
      for (const page of ["/today", "/tasks", "/dashboard"]) expect(mockRevalidatePath).toHaveBeenCalledWith(page)
    })

    it("says so when it fails", async () => {
      ;(mockPrisma.task.delete as jest.Mock).mockRejectedValue(new Error("Database error"))
      expect(await deleteTask("task-1")).toEqual({ error: "Failed to delete task" })
    })
  })

  describe("getTasks", () => {
    it("should return empty array when no userId provided and no session", async () => {
      mockAuth.mockResolvedValue(null)

      const result = await getTasks()

      expect(result).toEqual([])
    })

    it("should return empty array when session has no user", async () => {
      mockAuth.mockResolvedValue({} as any)

      const result = await getTasks()

      expect(result).toEqual([])
    })

    it("should get tasks for authenticated user", async () => {
      mockAuth.mockResolvedValue(mockSession)
      const tasks = [
        { id: "task-1", userId: "user-123", title: "Task 1", tags: [] },
        { id: "task-2", userId: "user-123", title: "Task 2", tags: [] }
      ]
      mockPrisma.task.findMany.mockResolvedValue(tasks)

      const result = await getTasks()

      expect(mockPrisma.task.findMany).toHaveBeenCalledWith({
        where: { userId: "user-123" },
        orderBy: [{ order: "asc" }, { createdAt: "desc" }],
        include: {
          tags: { include: { tag: true } },
          recurrence: true,
          reminders: { select: { id: true, triggerAt: true, snoozedFrom: true }, orderBy: { triggerAt: "asc" } },
        }
      })
      expect(result).toEqual(tasks.map((t) => ({ ...t, actualMin: 0 })))
    })

    it("derives actualMin from each task's completed pomodoro sessions", async () => {
      mockAuth.mockResolvedValue(mockSession)
      mockPrisma.task.findMany.mockResolvedValue([
        { id: "task-1", userId: "user-123", title: "T1", tags: [] },
        { id: "task-2", userId: "user-123", title: "T2", tags: [] },
      ] as any)
      ;(mockPrisma.focusSession.findMany as jest.Mock).mockResolvedValue([
        { taskId: "task-1", startTime: new Date("2026-07-10T10:00:00Z"), endTime: new Date("2026-07-10T10:25:00Z") },
        { taskId: "task-1", startTime: new Date("2026-07-10T11:00:00Z"), endTime: new Date("2026-07-10T11:30:00Z") },
        { taskId: "ghost", startTime: new Date("2026-07-10T09:00:00Z"), endTime: new Date("2026-07-10T09:30:00Z") },
      ])

      const result = await getTasks()

      expect(result.find((t: any) => t.id === "task-1")?.actualMin).toBe(55) // 25 + 30
      expect(result.find((t: any) => t.id === "task-2")?.actualMin).toBe(0)
      // Only completed pomodoros for owned tasks are summed.
      expect(mockPrisma.focusSession.findMany).toHaveBeenCalledWith({
        where: {
          userId: "user-123",
          status: "completed",
          type: "pomodoro",
          taskId: { not: null },
        },
        select: { taskId: true, startTime: true, endTime: true },
      })
    })

    it("always scopes to the session user and never to a caller-supplied id", async () => {
      // Regression: getTasks used to accept an optional `userId` and skip auth()
      // when it was supplied. Because this module is "use server", that made it a
      // public endpoint that would return any user's tasks for a guessed id.
      const tasks = [
        { id: "task-1", userId: "user-123", title: "Task 1", tags: [] }
      ]
      mockPrisma.task.findMany.mockResolvedValue(tasks)

      // A caller-supplied argument must be inert: the signature takes none, and
      // an extra positional arg sent over the wire cannot influence the scope.
      const result = await (getTasks as unknown as (u?: string) => Promise<unknown[]>)("custom-user")

      expect(mockAuth).toHaveBeenCalled()
      expect(mockPrisma.task.findMany).toHaveBeenCalledWith({
        where: { userId: "user-123" },
        orderBy: [{ order: "asc" }, { createdAt: "desc" }],
        include: {
          tags: { include: { tag: true } },
          recurrence: true,
          reminders: { select: { id: true, triggerAt: true, snoozedFrom: true }, orderBy: { triggerAt: "asc" } },
        }
      })
      expect(result).toEqual(tasks.map((t) => ({ ...t, actualMin: 0 })))
    })

    it("returns an empty list when there is no session", async () => {
      mockAuth.mockResolvedValue(null)

      const result = await getTasks()

      expect(result).toEqual([])
      expect(mockPrisma.task.findMany).not.toHaveBeenCalled()
    })

    it("should return empty array on error", async () => {
      mockAuth.mockResolvedValue(mockSession)
      mockPrisma.task.findMany.mockRejectedValue(new Error("Database error"))

      const result = await getTasks()

      expect(result).toEqual([])
    })

    it("should order tasks by order asc then createdAt desc", async () => {
      mockAuth.mockResolvedValue(mockSession)
      mockPrisma.task.findMany.mockResolvedValue([])

      await getTasks()

      const findManyCall = mockPrisma.task.findMany.mock.calls[0]
      expect(findManyCall[0].orderBy).toEqual([
        { order: "asc" },
        { createdAt: "desc" }
      ])
    })
  })

  describe("reorderTask", () => {
    it("should return unauthorized when no session exists", async () => {
      mockAuth.mockResolvedValue(null)

      const result = await reorderTask({
        id: "task-1",
        newStatus: "in-progress",
        newOrder: 1
      })

      expect(result).toEqual({ error: "Unauthorized" })
    })

    it("should return error when task not found", async () => {
      mockAuth.mockResolvedValue(mockSession)
      mockPrisma.task.findFirst.mockResolvedValue(null)

      const result = await reorderTask({
        id: "task-1",
        newStatus: "in-progress",
        newOrder: 1
      })

      expect(result).toEqual({ error: "Task not found" })
    })

    it("should update task status and order", async () => {
      mockAuth.mockResolvedValue(mockSession)
      const existingTask = {
        id: "task-1",
        userId: "user-123",
        status: "todo",
        order: 0
      }
      mockPrisma.task.findFirst.mockResolvedValue(existingTask)
      const updatedTask = {
        ...existingTask,
        status: "in-progress",
        order: 1
      }
      mockPrisma.task.update.mockResolvedValue(updatedTask)

      const result = await reorderTask({
        id: "task-1",
        newStatus: "in-progress",
        newOrder: 1
      })

      expect(mockPrisma.task.update).toHaveBeenCalledWith({
        include: expect.anything(), // what the answer holds
        where: { id: "task-1" },
        data: {
          status: "in-progress",
          order: 1,
          completedAt: null
        }
      })
      expect(result).toMatchObject({ success: true, recurred: false, task: { id: "task-1" } })
    })

    it("should verify task ownership before reorder", async () => {
      mockAuth.mockResolvedValue(mockSession)
      mockPrisma.task.findFirst.mockResolvedValue(null)

      const result = await reorderTask({
        id: "task-1",
        newStatus: "in-progress",
        newOrder: 1
      })

      expect(mockPrisma.task.findFirst).toHaveBeenCalledWith({
        where: { id: "task-1", userId: "user-123" }
      })
      expect(result).toEqual({ error: "Task not found" })
    })

    it("should revalidate paths after reordering task", async () => {
      mockAuth.mockResolvedValue(mockSession)
      mockPrisma.task.findFirst.mockResolvedValue({
        id: "task-1",
        userId: "user-123"
      })
      mockPrisma.task.update.mockResolvedValue({
        id: "task-1",
        status: "in-progress",
        order: 2
      })

      await reorderTask({
        id: "task-1",
        newStatus: "in-progress",
        newOrder: 2
      })

      expect(mockRevalidatePath).toHaveBeenCalledWith("/tasks")
      expect(mockRevalidatePath).toHaveBeenCalledWith("/dashboard")
    })

    it("should return error on reorder failure", async () => {
      mockAuth.mockResolvedValue(mockSession)
      mockPrisma.task.findFirst.mockResolvedValue({
        id: "task-1",
        userId: "user-123"
      })
      mockPrisma.task.update.mockRejectedValue(new Error("Database error"))

      const result = await reorderTask({
        id: "task-1",
        newStatus: "in-progress",
        newOrder: 1
      })

      expect(result).toEqual({ error: "Failed to reorder task" })
    })

    it("should handle different status values", async () => {
      mockAuth.mockResolvedValue(mockSession)
      mockPrisma.task.findFirst.mockResolvedValue({
        id: "task-1",
        userId: "user-123"
      })
      mockPrisma.task.update.mockResolvedValue({
        id: "task-1",
        status: "in-progress"
      })

      await reorderTask({
        id: "task-1",
        newStatus: "in-progress",
        newOrder: 0
      })

      expect(mockPrisma.task.update).toHaveBeenCalledWith({
        include: expect.anything(), // what the answer holds
        where: { id: "task-1" },
        data: {
          status: "in-progress",
          order: 0,
          completedAt: null
        }
      })
    })

    it("rejects a status outside TASK_STATUSES", async () => {
      // Task.status is an unconstrained String column and reorderTask is a public
      // action, so an arbitrary value used to land in the database and then belong
      // to no board column, no filter and no smart list.
      mockAuth.mockResolvedValue(mockSession)

      const result = await reorderTask({ id: "task-1", newStatus: "done", newOrder: 0 })

      expect(result).toEqual({ error: "Invalid status" })
      expect(mockPrisma.task.update).not.toHaveBeenCalled()
    })

    it("rejects a non-integer order", async () => {
      mockAuth.mockResolvedValue(mockSession)

      const result = await reorderTask({ id: "task-1", newStatus: "todo", newOrder: 1.5 })

      expect(result).toEqual({ error: "Invalid order" })
      expect(mockPrisma.task.update).not.toHaveBeenCalled()
    })

    describe("in the Completed column", () => {
      const doneAt = new Date(2026, 6, 1)
      const recurrence = {
        id: "r1", freq: "weekly", interval: 1, anchorMode: "due",
        completedCount: 0, count: null, until: null, byWeekday: [],
      }
      const drop = async (task: object) => {
        mockAuth.mockResolvedValue(mockSession)
        ;(mockPrisma.task.findFirst as jest.Mock).mockResolvedValue({ id: "a", reminders: [], ...task })
        const result = await reorderTask({ id: "a", newStatus: "completed", newOrder: 15 })
        const written = (mockPrisma.task.update as jest.Mock).mock.calls.map(([arg]) => arg.data)
        return { result, written }
      }

      it("keeps the place a finished task is moved to", async () => {
        const { result, written } = await drop({ status: "completed", completedAt: doneAt })
        expect(result).toMatchObject({ success: true })
        expect(written).toEqual([{ status: "completed", order: 15, completedAt: doneAt }])
      })

      it("does not start a finished repeating task again when it is only moved", async () => {
        const { written } = await drop({ status: "completed", completedAt: doneAt, recurrence })
        expect(written).toEqual([{ status: "completed", order: 15, completedAt: doneAt }])
      })

      it("finishes a task that is dropped there, at that place", async () => {
        const { written } = await drop({ status: "todo", completedAt: null, recurrence: null })
        expect(written).toEqual([
          { status: "completed", completedAt: expect.any(Date) },
          { status: "completed", order: 15, completedAt: expect.any(Date) },
        ])
      })

      it("rolls a repeating task forward, with no place in a column it is not in", async () => {
        const { result, written } = await drop({
          status: "todo", completedAt: null, dueDate: new Date(2026, 6, 15), startDate: null, recurrence,
        })
        // With what it takes to take it back.
        expect(result).toMatchObject({
          success: true, recurred: true, next: "2026-07-22", before: { dueDate: new Date(2026, 6, 15), completedCount: 0 },
        })
        expect(written).toEqual([
          { dueDate: new Date(2026, 6, 22), startDate: null, status: "todo", completedAt: null },
        ])
      })

      it("says so when finishing it fails", async () => {
        ;(mockPrisma.task.update as jest.Mock).mockRejectedValueOnce(new Error("db down"))
        const { result, written } = await drop({ status: "todo", completedAt: null, recurrence: null })
        expect(result).toEqual({ error: "Failed to reorder task" })
        expect(written).toHaveLength(1)
      })
    })
  })

  describe("renumberTasks", () => {
    const ids = ["a", "b", "c"]
    const owned = ids.map((id) => ({ id, status: "todo", completedAt: null }))
    /** The data of every write made to one task, in order. */
    const writesTo = (id: string) =>
      (mockPrisma.task.update as jest.Mock).mock.calls
        .map(([arg]) => arg)
        .filter((arg) => arg.where.id === id)
        .map((arg) => arg.data)

    it("returns unauthorized without a session", async () => {
      mockAuth.mockResolvedValue(null)

      expect(await renumberTasks("todo", ids, "b")).toEqual({ error: "Unauthorized" })
      expect(mockPrisma.$transaction).not.toHaveBeenCalled()
    })

    it("respaces the column as index * 10 in ONE transaction", async () => {
      // The whole point: after a renumber every neighbouring gap is 10 again, so
      // the midpoint insert has room and the slot stops being un-insertable.
      mockAuth.mockResolvedValue(mockSession)
      ;(mockPrisma.task.findMany as jest.Mock).mockResolvedValue(owned)
      ;(mockPrisma.$transaction as jest.Mock).mockResolvedValue([])

      const res = await renumberTasks("todo", ids, "b")

      expect(res).toEqual({ success: true, count: 3 })
      expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1)
      expect(mockPrisma.task.update).toHaveBeenNthCalledWith(1, {
        where: { id: "a" },
        data: { order: 0 },
      })
      expect(mockPrisma.task.update).toHaveBeenNthCalledWith(2, {
        where: { id: "b" },
        data: { order: 10 },
      })
      expect(mockPrisma.task.update).toHaveBeenNthCalledWith(3, {
        where: { id: "c" },
        data: { order: 20 },
      })
    })

    describe("when the dropped card came from another column", () => {
      const doneAt = new Date(2026, 6, 1)

      beforeEach(() => {
        mockAuth.mockResolvedValue(mockSession)
        ;(mockPrisma.$transaction as jest.Mock).mockResolvedValue([])
      })

      it("rolls a recurring task forward instead of ending its series", async () => {
        // It used to be relabelled "completed" with no completion time and no
        // next date, so the task never came back.
        ;(mockPrisma.task.findMany as jest.Mock).mockResolvedValue([
          { id: "a", status: "completed", completedAt: doneAt },
          { id: "b", status: "todo", completedAt: null },
          { id: "c", status: "completed", completedAt: doneAt },
        ])
        ;(mockPrisma.task.findFirst as jest.Mock).mockResolvedValue({
          id: "b",
          dueDate: new Date(2026, 6, 15),
          startDate: null,
          reminders: [],
          recurrence: {
            id: "r1", freq: "weekly", interval: 1, anchorMode: "due",
            completedCount: 0, count: null, until: null, byWeekday: [],
          },
        })

        expect(await renumberTasks("completed", ids, "b")).toEqual({ success: true, count: 2 })

        // One write: the roll. No position in a column it is no longer in.
        expect(writesTo("b")).toEqual([
          { dueDate: new Date(2026, 6, 22), startDate: null, status: "todo", completedAt: null },
        ])
        expect(writesTo("a")).toEqual([{ order: 0 }])
        expect(writesTo("c")).toEqual([{ order: 20 }])
      })

      it("records when a one-off task was finished", async () => {
        ;(mockPrisma.task.findMany as jest.Mock).mockResolvedValue([
          { id: "a", status: "completed", completedAt: doneAt },
          { id: "b", status: "in-progress", completedAt: null },
          { id: "c", status: "completed", completedAt: doneAt },
        ])
        ;(mockPrisma.task.findFirst as jest.Mock).mockResolvedValue({
          id: "b", completedAt: null, recurrence: null,
        })

        await renumberTasks("completed", ids, "b")

        expect(writesTo("b")).toEqual([
          { status: "completed", completedAt: expect.any(Date) },
          { order: 10 },
        ])
      })

      it("forgets the completion time of a card dragged back out of Completed", async () => {
        ;(mockPrisma.task.findMany as jest.Mock).mockResolvedValue([
          { id: "a", status: "todo", completedAt: null },
          { id: "b", status: "completed", completedAt: doneAt },
          { id: "c", status: "todo", completedAt: null },
        ])

        await renumberTasks("todo", ids, "b")

        expect(writesTo("b")).toEqual([{ order: 10, status: "todo", completedAt: null }])
      })

      it("changes the status of the dropped card only", async () => {
        // "c" was reopened on the phone after this tab loaded. The tab still lists
        // it under Completed, and moving "b" must not finish it again.
        ;(mockPrisma.task.findMany as jest.Mock).mockResolvedValue([
          { id: "a", status: "completed", completedAt: doneAt },
          { id: "b", status: "todo", completedAt: null },
          { id: "c", status: "in-progress", completedAt: null },
        ])
        ;(mockPrisma.task.findFirst as jest.Mock).mockResolvedValue({
          id: "b", completedAt: null, recurrence: null,
        })

        await renumberTasks("completed", ids, "b")

        expect(writesTo("c")).toEqual([{ order: 20 }])
      })

      it("does not respace around a card it failed to complete", async () => {
        ;(mockPrisma.task.findMany as jest.Mock).mockResolvedValue([
          { id: "a", status: "completed", completedAt: doneAt },
          { id: "b", status: "todo", completedAt: null },
          { id: "c", status: "completed", completedAt: doneAt },
        ])
        ;(mockPrisma.task.findFirst as jest.Mock).mockRejectedValue(new Error("db down"))

        expect(await renumberTasks("completed", ids, "b")).toEqual({
          error: "Failed to complete task",
        })
        expect(mockPrisma.$transaction).not.toHaveBeenCalled()
      })
    })

    it("refuses a dropped card that is not in the order it was given", async () => {
      mockAuth.mockResolvedValue(mockSession)

      expect(await renumberTasks("todo", ["a", "c"], "b")).toEqual({ error: "Task not found" })
      expect(mockPrisma.task.findMany).not.toHaveBeenCalled()
    })

    it("refuses when any id is not the caller's", async () => {
      // findMany is already scoped by userId, so a foreign id simply doesn't come
      // back — a short result set is the ownership failure.
      mockAuth.mockResolvedValue(mockSession)
      ;(mockPrisma.task.findMany as jest.Mock).mockResolvedValue([{ id: "a" }, { id: "b" }])

      expect(await renumberTasks("todo", ids, "b")).toEqual({ error: "Task not found" })
      expect(mockPrisma.$transaction).not.toHaveBeenCalled()
    })

    it("rejects a status outside TASK_STATUSES", async () => {
      mockAuth.mockResolvedValue(mockSession)

      expect(await renumberTasks("done", ids, "b")).toEqual({ error: "Invalid status" })
      expect(mockPrisma.task.findMany).not.toHaveBeenCalled()
    })

    it("rejects duplicates, which would silently drop a task's position", async () => {
      mockAuth.mockResolvedValue(mockSession)

      expect(await renumberTasks("todo", ["a", "b", "a"], "b")).toEqual({
        error: "Duplicate task in order",
      })
      expect(mockPrisma.task.findMany).not.toHaveBeenCalled()
    })

    it("rejects an empty list and an implausibly large one", async () => {
      mockAuth.mockResolvedValue(mockSession)

      expect(await renumberTasks("todo", [], "b")).toEqual({ error: "Nothing to reorder" })
      const huge = Array.from({ length: 501 }, (_, i) => `t${i}`)
      expect(await renumberTasks("todo", huge, "t0")).toEqual({
        error: "Too many tasks to reorder at once",
      })
      expect(mockPrisma.$transaction).not.toHaveBeenCalled()
    })

    it("reports failure rather than leaving the caller believing it persisted", async () => {
      mockAuth.mockResolvedValue(mockSession)
      ;(mockPrisma.task.findMany as jest.Mock).mockResolvedValue(owned)
      ;(mockPrisma.$transaction as jest.Mock).mockRejectedValue(new Error("db down"))

      expect(await renumberTasks("todo", ids, "b")).toEqual({ error: "Failed to reorder tasks" })
    })
  })

  describe("completeTask", () => {
    it("returns unauthorized without a session", async () => {
      mockAuth.mockResolvedValue(null)
      expect(await completeTask("task-1")).toEqual({ error: "Unauthorized" })
    })

    it("completes a non-recurring task", async () => {
      mockAuth.mockResolvedValue(mockSession)
      ;(mockPrisma.task.findFirst as jest.Mock).mockResolvedValue({
        id: "task-1",
        userId: "user-123",
        recurrence: null,
      })
      ;(mockPrisma.task.update as jest.Mock).mockResolvedValue({ id: "task-1", status: "completed" })

      const res = await completeTask("task-1")

      const call = (mockPrisma.task.update as jest.Mock).mock.calls[0][0]
      expect(call.where).toEqual({ id: "task-1" })
      expect(call.data.status).toBe("completed")
      expect(call.data.completedAt).toBeInstanceOf(Date)
      expect(res).toEqual(expect.objectContaining({ success: true }))
    })

    it("rolls a recurring task forward to its next occurrence", async () => {
      mockAuth.mockResolvedValue(mockSession)
      ;(mockPrisma.task.findFirst as jest.Mock).mockResolvedValue({
        id: "task-1",
        userId: "user-123",
        dueDate: new Date(2026, 6, 15),
        startDate: null,
        recurrence: {
          id: "r1",
          freq: "weekly",
          interval: 1,
          anchorMode: "due",
          completedCount: 0,
          count: null,
          until: null,
          byWeekday: [],
        },
      })
      ;(mockPrisma.$transaction as jest.Mock).mockResolvedValue([])

      const res = await completeTask("task-1")

      // Rolled forward: same row, next day, back to todo, rule count bumped.
      expect(mockPrisma.task.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "task-1" },
          data: expect.objectContaining({
            status: "todo",
            completedAt: null,
            dueDate: new Date(2026, 6, 22),
          }),
        })
      )
      expect(mockPrisma.recurrenceRule.update).toHaveBeenCalledWith({
        where: { id: "r1" },
        data: { completedCount: 1 },
      })
      // Its steps are to be done again, too.
      expect(mockPrisma.task.updateMany).toHaveBeenCalledWith({
        where: { parentTaskId: "task-1", status: "completed" },
        data: { status: "todo", completedAt: null },
      })
      // With what the page needs to take it back.
      expect(res).toMatchObject({
        success: true,
        recurred: true,
        before: {
          dueDate: new Date(2026, 6, 15),
          completedCount: 0,
          rolledTo: { dueDate: new Date(2026, 6, 22), completedCount: 1 },
        },
        next: "2026-07-22",
      })
      expect(mockRevalidatePath).toHaveBeenCalledWith("/today")
    })

    it("rolls a monthly recurring task forward using the stored anchor (no drift)", async () => {
      mockAuth.mockResolvedValue(mockSession)
      ;(mockPrisma.task.findFirst as jest.Mock).mockResolvedValue({
        id: "task-1",
        userId: "user-123",
        dueDate: new Date(2026, 1, 28), // currently the clamped Feb 28 occurrence
        startDate: null,
        recurrence: {
          id: "r1",
          freq: "monthly",
          interval: 1,
          anchorMode: "due",
          anchorDate: new Date(2026, 0, 31), // original: Jan 31
          completedCount: 1,
          count: null,
          until: null,
          byWeekday: [],
        },
      })
      ;(mockPrisma.$transaction as jest.Mock).mockResolvedValue([])

      await completeTask("task-1")

      // Recovers to Mar 31 (anchor + 2 months), not Mar 28 (drifted).
      expect(mockPrisma.task.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "task-1" },
          data: expect.objectContaining({ dueDate: new Date(2026, 2, 31) }),
        })
      )
    })
  })

  describe("what the Today page asks for", () => {
    const before = {
      dueDate: new Date(2026, 11, 28), startDate: null, status: "todo" as const, completedCount: 3,
      rolledTo: { dueDate: new Date(2027, 0, 4), completedCount: 4 }, steps: [], reminders: [],
    }
    const actions = [
      ["undoCompleteTask", () => undoCompleteTask("task-1", before)],
      ["moveTasks", () => moveTasks([{ id: "task-1", to: "2026-12-29" }])],
    ] as const

    it.each(actions)("%s is refused without a session", async (_, ask) => {
      mockAuth.mockResolvedValue(null)
      expect(await ask()).toEqual({ error: "Unauthorized" })
      expect(mockPrisma.task.findFirst).not.toHaveBeenCalled()
      expect(mockPrisma.task.findMany).not.toHaveBeenCalled()
    })

    it.each(actions)("%s says why it was refused", async (_, ask) => {
      mockAuth.mockResolvedValue(mockSession)
      ;(mockPrisma.task.findFirst as jest.Mock).mockResolvedValue(null)
      ;(mockPrisma.task.findMany as jest.Mock).mockResolvedValue([])
      expect(await ask()).toEqual({ error: "Task not found" })
      expect(mockRevalidatePath).not.toHaveBeenCalled()
    })

    it("moves a task of the user", async () => {
      mockAuth.mockResolvedValue(mockSession)
      ;(mockPrisma.task.findMany as jest.Mock).mockResolvedValue([
        { id: "task-1", dueDate: new Date(2026, 11, 28), startDate: null, reminders: [] },
      ])
      expect(await moveTasks([{ id: "task-1", to: "2026-12-29" }])).toEqual({ success: true })
      expect(mockPrisma.task.update).toHaveBeenCalledWith({
        where: { id: "task-1" },
        data: { dueDate: new Date(2026, 11, 29), startDate: null, postponed: { increment: 1 } },
      })
      expect(mockRevalidatePath).toHaveBeenCalledWith("/today")
    })
  })
})
