import { hash, compare } from "bcryptjs"
import { z } from "zod"
import { prisma } from "@/lib/prisma"
import { rateLimit, clearRateLimit, LOGIN_LIMIT } from "@/lib/rateLimit"
import { ApiError, badRequest, unauthorized, tooManyRequests } from "@/lib/apiResponse"
import { issueTokens, verifyRefreshToken } from "@/lib/apiAuth"
import { findUserByEmail, normalizeEmail } from "@/lib/email"

/**
 * Auth for the mobile API: register + login return a bearer token pair; refresh
 * exchanges a refresh token for a new pair. Password hashing mirrors the web
 * signup route (bcrypt, cost 10) so the same user rows work for both surfaces.
 */

// A valid-format bcrypt hash used only to spend the same CPU as a real comparison
// when the email doesn't exist, so login response time doesn't reveal whether an
// account exists (mitigates timing-based user enumeration).
const DUMMY_HASH = "$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy"

const credentialsSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(6),
  name: z.string().max(100).optional(),
})

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
})

function publicUser(user: { id: string; email: string; name: string | null }) {
  return { id: user.id, email: user.email, name: user.name }
}

export async function registerUser(input: unknown) {
  const { email: rawEmail, password, name } = credentialsSchema.parse(input)
  // Stored canonically, and the duplicate check ignores case — otherwise
  // `Sena@Gmail.com` and `sena@gmail.com` become two separate accounts.
  const email = normalizeEmail(rawEmail)

  const existing = await findUserByEmail(email)
  if (existing) {
    throw new ApiError(409, "A user with that email already exists")
  }

  const hashed = await hash(password, 10)
  const user = await prisma.user.create({
    data: { email, password: hashed, name },
    select: { id: true, email: true, name: true },
  })

  const tokens = await issueTokens(user.id, Date.now())
  return { user: publicUser(user), ...tokens }
}

export async function loginUser(input: unknown) {
  // From before the password is looked at: it may be changed while that is done.
  const since = Date.now()
  const { email, password } = loginSchema.parse(input)

  const user = await findUserByEmail(email)
  // Uniform error AND uniform timing: spend the bcrypt cost even when the email is
  // unknown, so response time doesn't reveal whether the account exists.
  if (!user) {
    await compare(password, DUMMY_HASH)
    throw unauthorized("Invalid email or password")
  }

  const match = await compare(password, user.password)
  if (!match) throw unauthorized("Invalid email or password")

  const tokens = await issueTokens(user.id, since)
  return { user: publicUser(user), ...tokens }
}

export async function refreshTokens(input: unknown) {
  const parsed = z.object({ refreshToken: z.string().min(1) }).safeParse(input)
  if (!parsed.success) throw badRequest("refreshToken is required")

  const { userId, since } = await verifyRefreshToken(parsed.data.refreshToken)

  // Ensure the user still exists (a deleted account's refresh token is dead).
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, name: true },
  })
  if (!user) throw unauthorized("Invalid or expired refresh token")

  const tokens = await issueTokens(user.id, since)
  return { user: publicUser(user), ...tokens }
}

const deleteSchema = z.object({ password: z.string().min(1) })

/**
 * Delete the account and everything it owns, in one statement.
 *
 * Every user-owned table cascades on `User` (schema.prisma), so `user.delete`
 * takes tasks, habits and their check-ins, goals, sessions, reminders, tags,
 * saved views, push subscriptions, idempotency keys and tombstones with it. No
 * second query, no partial state to recover from.
 *
 * The PASSWORD IS REQUIRED AGAIN. A bearer token alone — on a phone left
 * unlocked, or a session cookie on a shared machine — must not be enough to
 * erase an account. Password attempts are throttled per account with the same
 * budget as login, since this is a login-strength check on a known account.
 *
 * Google Play requires this of any app that lets users create an account, and
 * asks for the in-app path and a public URL: docs/DELETE_ACCOUNT.md in the
 * mobile repo.
 */
export async function deleteAccount(userId: string, input: unknown, since?: number) {
  const { password } = deleteSchema.parse(input)
  await provenBy(userId, password, since)
  await prisma.user.delete({ where: { id: userId } })
  return { success: true }
}

/**
 * The account, for whoever knows its password. So many tries for each device (`since`): one
 * that was stolen is not to use up those of the owner, who is about to sign it out.
 */
async function provenBy(userId: string, password: string, since = 0) {
  const key = `proof:${userId}:${since}`
  const limited = rateLimit(key, LOGIN_LIMIT)
  if (!limited.allowed) throw tooManyRequests(limited.retryAfter)

  const user = await prisma.user.findUnique({ where: { id: userId } })
  if (!user) throw unauthorized()
  if (!(await compare(password, user.password))) throw unauthorized("Invalid password")
  clearRateLimit(key)
  return user
}

const elsewhereSchema = z.object({
  password: z.string().min(1),
  newPassword: credentialsSchema.shape.password.optional(),
  /** The push endpoint of the browser that asks. */
  keep: z.string().max(2000).optional(),
})

/**
 * Sign out every device but the one that asks, which has been signed in since `since`,
 * with another password from now on if one is given.
 *
 * A browser stays as it is (`stays`). A phone goes on with the new tokens in the answer, and
 * the ones it had are over too: they may be what was stolen.
 *
 * Tokens can't be taken back. What can be said is from when on they count.
 */
export async function signOutElsewhere(userId: string, input: unknown, since: number | undefined, stays = false) {
  const { password, newPassword, keep } = elsewhereSchema.parse(input)
  const user = await provenBy(userId, password, since)
  const hashed = newPassword && (await hash(newPassword, 10)) // takes a while, so before the clock is read
  const from = new Date()
  await prisma.$transaction([
    prisma.user.update({
      where: { id: userId },
      data: {
        sessionsFrom: from,
        sessionKept: stays && since ? new Date(since) : null,
        // A way in as well, and one that whoever is to be kept out may have copied.
        calendarToken: null,
        ...(hashed && { password: hashed }),
      },
    }),
    // They would go on showing the reminders.
    prisma.pushSubscription.deleteMany({ where: { userId, ...(keep && { endpoint: { not: keep } }) } }),
  ])
  return { user: publicUser(user), ...(await issueTokens(userId, from.getTime())) }
}
