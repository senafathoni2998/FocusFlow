"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { auth } from "@/lib/auth"
import { ApiError } from "@/lib/apiResponse"
import * as sessionService from "@/lib/services/sessionService"

/**
 * The web timer's way to sessionService, which holds the rules: what may be
 * started, that only a running session ends, and that it never counts for longer
 * than it was planned to take.
 */

export async function startSession(taskId: string | null, type: string, duration: number) {
  const session = await auth()

  if (!session?.user?.id) {
    return { error: "Unauthorized" }
  }

  try {
    const focusSession = await sessionService.startSession(session.user.id, { taskId, type, duration })

    revalidatePath("/dashboard")
    return { success: true, session: focusSession }
  } catch (error) {
    if (error instanceof z.ZodError) return { error: "Invalid input" }
    return { error: error instanceof ApiError ? error.message : "Failed to start session" }
  }
}

/**
 * `final` says that this session cannot be completed, now or later. Any other error
 * is about the moment, and the timer asks again.
 *
 * That goes for somebody else having signed in from another tab, too. To them there
 * is no such session, but `userId`, whose timer it is, can still come back to it.
 */
export async function completeSession(sessionId: string, userId: string) {
  const session = await auth()

  if (!session?.user?.id || session.user.id !== userId) {
    return { error: "Unauthorized" }
  }

  try {
    const focusSession = await sessionService.completeSession(session.user.id, sessionId)

    revalidatePath("/dashboard")
    return { success: true, session: focusSession }
  } catch (error) {
    if (error instanceof ApiError) return { error: error.message, final: true }
    return { error: "Failed to complete session" }
  }
}

export async function cancelSession(sessionId: string) {
  const session = await auth()

  if (!session?.user?.id) {
    return { error: "Unauthorized" }
  }

  try {
    await sessionService.cancelSession(session.user.id, sessionId)

    revalidatePath("/dashboard")
    return { success: true }
  } catch (error) {
    return { error: error instanceof ApiError ? error.message : "Failed to cancel session" }
  }
}

export async function getUserSessions(days: number = 30) {
  const session = await auth()

  if (!session?.user?.id) {
    return []
  }

  try {
    return await sessionService.getUserSessions(session.user.id, days)
  } catch (error) {
    return []
  }
}
