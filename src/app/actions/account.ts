"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { auth } from "@/lib/auth"
import { ApiError } from "@/lib/apiResponse"
import { deleteAccount, signOutElsewhere } from "@/lib/services/authService"

/**
 * Delete the signed-in account. The web half of the same feature the mobile
 * app reaches through DELETE /api/v1/auth/me; one service, two doors.
 *
 * The caller signs the browser out afterwards — the JWT session cookie would
 * otherwise outlive the row it names, and every page would fail on a user that
 * no longer exists.
 */
export async function deleteMyAccount(password: string) {
  const session = await auth()
  const userId = session?.user?.id
  if (!userId) return { error: "Unauthorized" }

  try {
    await deleteAccount(userId, { password }, session.signedInAt)
    return { success: true }
  } catch (e) {
    return { error: e instanceof ApiError ? e.message : "Could not delete the account" }
  }
}

/** Sign out every other device, with another password from now on if one is given. */
export async function signOutOthers(input: { password: string; newPassword?: string; keep?: string }) {
  const session = await auth()
  if (!session?.user?.id) return { error: "Unauthorized" }

  try {
    await signOutElsewhere(session.user.id, input, session.signedInAt, true)
    revalidatePath("/settings") // which shows the calendar link
    return { success: true }
  } catch (e) {
    if (e instanceof z.ZodError) return { error: "A password has at least 6 characters." }
    return { error: e instanceof ApiError ? e.message : "Could not change that. Try again." }
  }
}
