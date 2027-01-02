"use server"

import { headers } from "next/headers"
import { revalidatePath } from "next/cache"
import { auth } from "@/lib/auth"
import { appOrigin } from "@/lib/appOrigin"
import { isDemo, NOT_IN_DEMO } from "@/lib/demo"
import { newCalendarLink, stopCalendarLink } from "@/lib/services/calendarService"

/** A first link, or another one that makes the old one stop working. */
export async function makeCalendarLink() {
  const session = await auth()
  if (!session?.user?.id) return { error: "Unauthorized" }
  if (isDemo()) return { error: NOT_IN_DEMO }

  try {
    const link = await newCalendarLink(session.user.id, appOrigin(await headers()))
    revalidatePath("/settings")
    return { success: true, link }
  } catch {
    return { error: "Could not make a link. Try again." }
  }
}

export async function removeCalendarLink() {
  const session = await auth()
  if (!session?.user?.id) return { error: "Unauthorized" }

  try {
    await stopCalendarLink(session.user.id)
    revalidatePath("/settings")
    return { success: true }
  } catch {
    return { error: "Could not stop the link. Try again." }
  }
}
