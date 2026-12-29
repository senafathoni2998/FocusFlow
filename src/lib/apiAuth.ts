import { SignJWT, jwtVerify, type JWTPayload } from "jose"
import { unauthorized } from "@/lib/apiResponse"
import { isSignedIn } from "@/lib/signedIn"

/**
 * Bearer-token auth for the mobile REST API (`/api/v1/*`).
 *
 * The web app authenticates with a NextAuth session cookie, which native clients
 * can't use. Here we mint plain HS256-signed JWTs (access + refresh) keyed on the
 * same server secret and read them from the `Authorization: Bearer <token>` header.
 * These are independent of the NextAuth session — the two schemes coexist.
 */

const ACCESS_TTL = "30d"
const REFRESH_TTL = "90d"
const ISSUER = "focusflow"
const ACCESS_AUD = "focusflow-mobile"
const REFRESH_AUD = "focusflow-mobile-refresh"

/** Thrown when the server has no signing secret — a misconfiguration, not a bad token. */
class MissingSecretError extends Error {
  constructor() {
    super("NEXTAUTH_SECRET (or AUTH_SECRET) is not set")
    this.name = "MissingSecretError"
  }
}

function secretKey(): Uint8Array {
  const secret = process.env.NEXTAUTH_SECRET || process.env.AUTH_SECRET
  if (!secret) {
    throw new MissingSecretError()
  }
  return new TextEncoder().encode(secret)
}

async function sign(userId: string, ttl: string, audience: string, since: number): Promise<string> {
  return new SignJWT({ sub: userId, since })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setIssuer(ISSUER)
    .setAudience(audience)
    .setExpirationTime(ttl)
    .sign(secretKey())
}

export function signAccessToken(userId: string, since = Date.now()): Promise<string> {
  return sign(userId, ACCESS_TTL, ACCESS_AUD, since)
}

export function signRefreshToken(userId: string, since = Date.now()): Promise<string> {
  return sign(userId, REFRESH_TTL, REFRESH_AUD, since)
}

/**
 * Mint a fresh access+refresh pair (used by login/register/refresh).
 *
 * `since` is when somebody signed in with a password (epoch ms), and stays that when the
 * pair is renewed. If it were the time of each token, one that is renewed just while the
 * others are signed out would count as new, for ever.
 */
export async function issueTokens(userId: string, since: number): Promise<{
  accessToken: string
  refreshToken: string
  tokenType: "Bearer"
  expiresIn: number
}> {
  const [accessToken, refreshToken] = await Promise.all([
    signAccessToken(userId, since),
    signRefreshToken(userId, since),
  ])
  return {
    accessToken,
    refreshToken,
    tokenType: "Bearer",
    // Seconds — informational for the client; matches ACCESS_TTL (30 days).
    expiresIn: 30 * 24 * 60 * 60,
  }
}

/** Who it is, and since when they are signed in. It tells their devices from each other. */
export interface ApiSession {
  userId: string
  since: number
}

async function verify(token: string, audience: string, wrong: string): Promise<ApiSession> {
  let payload: JWTPayload
  try {
    ;({ payload } = await jwtVerify(token, secretKey(), { issuer: ISSUER, audience }))
  } catch (err) {
    // A missing secret used to be indistinguishable from a bad token, so an
    // unconfigured server told every client its credentials were invalid — and
    // the Flutter app responded by discarding them and demanding a re-login it
    // could never complete. Let it surface as a 500 so the real cause is visible.
    if (err instanceof MissingSecretError) throw err
    throw unauthorized(wrong)
  }
  const { sub, iat } = payload
  // A token from before that was kept has only its own time.
  const since = typeof payload.since === "number" ? payload.since : (iat ?? 0) * 1000
  // Outside of the above for the same reason: that this fails says nothing of the token.
  if (typeof sub !== "string" || !(await isSignedIn(sub, since))) throw unauthorized(wrong)
  return { userId: sub, since }
}

/** Verify an access token. Throws 401 otherwise. */
export function verifyAccessToken(token: string): Promise<ApiSession> {
  return verify(token, ACCESS_AUD, "Invalid or expired token")
}

/** Verify a refresh token. Throws 401 otherwise. */
export function verifyRefreshToken(token: string): Promise<ApiSession> {
  return verify(token, REFRESH_AUD, "Invalid or expired refresh token")
}

/** Extract the bearer token from an Authorization header, or null. */
export function bearerFrom(req: Request): string | null {
  const header = req.headers.get("authorization") || req.headers.get("Authorization")
  if (!header) return null
  const match = /^Bearer\s+(.+)$/i.exec(header.trim())
  return match ? match[1].trim() : null
}

/**
 * Require a valid access token and return the authenticated userId. Throws a 401
 * `ApiError` (surfaced as JSON by `handleRoute`) when the header is missing or the
 * token is invalid/expired.
 */
export const requireApiUser = async (req: Request): Promise<string> => (await requireApiSession(req)).userId

export async function requireApiSession(req: Request): Promise<ApiSession> {
  const token = bearerFrom(req)
  if (!token) {
    throw unauthorized("Missing bearer token")
  }
  return verifyAccessToken(token)
}
