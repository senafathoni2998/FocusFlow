import { handleRoute, ok, readJson, tooManyRequests, WITHOUT_ACCOUNT } from "@/lib/apiResponse"
import { loginUser } from "@/lib/services/authService"
import { clientKey, rateLimit, clearRateLimit, LOGIN_LIMIT } from "@/lib/rateLimit"
import { normalizeEmail } from "@/lib/email"

export const runtime = "nodejs"

/** POST /api/v1/auth/login — verify credentials, return the bearer token pair. */
export const POST = handleRoute(async (req) => {
  // Two buckets, charged differently — and the difference matters.
  //
  // The per-IP bucket counts EVERY attempt: it limits one host's throughput, and
  // the only party it can inconvenience is that host.
  //
  // The per-account bucket is emptied by the right password, so the owner's own
  // sign-ins never add up. It is charged before the password is looked at, as on
  // the web: of guesses that are made at the same time none has failed yet when
  // the next one comes in, and all of them were let through.
  //
  // Per IP it is charged BEFORE the body is parsed, matching register. Parsing
  // first meant a flood of malformed requests cost the sender nothing while still
  // occupying the server.
  const ip = rateLimit(`login:ip:${clientKey(req)}`, LOGIN_LIMIT)
  if (!ip.allowed) throw tooManyRequests(ip.retryAfter)

  const body = await readJson(req, WITHOUT_ACCOUNT)

  const rawEmail = (body as { email?: unknown })?.email
  const acctKey =
    typeof rawEmail === "string" && rawEmail.length > 0
      ? `login:acct:${normalizeEmail(rawEmail)}`
      : null

  if (acctKey) {
    const acct = rateLimit(acctKey, LOGIN_LIMIT)
    if (!acct.allowed) throw tooManyRequests(acct.retryAfter)
  }

  const result = await loginUser(body)
  if (acctKey) clearRateLimit(acctKey)
  return ok(result)
})
