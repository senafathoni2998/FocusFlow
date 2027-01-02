/**
 * Brute-force protection for the credential endpoints.
 *
 * Login and registration had no throttling at all, so an attacker who could reach
 * the app could try passwords as fast as bcrypt would answer — and the same
 * absence made registration a free account-spam endpoint. DECISIONS.md B5 flagged
 * this as acceptable "on a LAN / behind a VPN"; it is not acceptable the moment
 * the backend is reachable from anywhere else, and there was nothing to switch on
 * when that day came.
 *
 * Deliberately in-memory:
 *   - This is a single-instance self-hosted app. A Redis dependency would be a
 *     bigger operational burden than the problem it solves here.
 *   - Counters reset on restart. That is a real weakness against an attacker who
 *     can bounce the process, but they'd need code execution to do that, at which
 *     point rate limiting is not what's protecting you.
 *   - It does NOT work across replicas. If you ever run more than one instance,
 *     move this to the reverse proxy or a shared store.
 *
 * Fixed-window rather than sliding: a burst straddling a boundary can get up to
 * 2x the limit, which is irrelevant at these thresholds and keeps the bookkeeping
 * to one integer per key.
 */

import { BlockList, isIP } from "node:net"

type Bucket = { count: number; resetAt: number }

const buckets = new Map<string, Bucket>()

/** Stop the map growing without bound on a long-lived process. */
const MAX_KEYS = 10_000

function sweep(now: number) {
  if (buckets.size < MAX_KEYS) return
  for (const [key, b] of buckets) {
    if (b.resetAt <= now) buckets.delete(key)
  }
  // Still oversized (a real flood of distinct keys): drop the oldest entries
  // rather than let memory grow unbounded.
  if (buckets.size >= MAX_KEYS) {
    const excess = buckets.size - Math.floor(MAX_KEYS / 2)
    let i = 0
    for (const key of buckets.keys()) {
      buckets.delete(key)
      if (++i >= excess) break
    }
  }
}

export interface RateLimitResult {
  allowed: boolean
  /** Whole seconds until the window resets — for the Retry-After header. */
  retryAfter: number
  remaining: number
}

export function rateLimit(
  key: string,
  { limit, windowMs }: { limit: number; windowMs: number },
  now: number = Date.now(),
): RateLimitResult {
  sweep(now)
  const existing = buckets.get(key)

  if (!existing || existing.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs })
    return { allowed: true, retryAfter: 0, remaining: limit - 1 }
  }

  existing.count += 1
  if (existing.count > limit) {
    return {
      allowed: false,
      retryAfter: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
      remaining: 0,
    }
  }
  return { allowed: true, retryAfter: 0, remaining: limit - existing.count }
}

/**
 * Read a bucket WITHOUT consuming from it.
 *
 * Needed wherever the decision to charge an attempt depends on its outcome —
 * see the login route, where only failures may count against the per-account
 * bucket.
 */
export function peekRateLimit(
  key: string,
  { limit }: { limit: number; windowMs: number },
  now: number = Date.now(),
): RateLimitResult {
  const existing = buckets.get(key)
  if (!existing || existing.resetAt <= now) {
    return { allowed: true, retryAfter: 0, remaining: limit }
  }
  if (existing.count >= limit) {
    return {
      allowed: false,
      retryAfter: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
      remaining: 0,
    }
  }
  return { allowed: true, retryAfter: 0, remaining: limit - existing.count }
}

/**
 * Give back one charge — for an attempt that turned out to be legitimate.
 *
 * Charging first and refunding, rather than charging failures afterwards, keeps
 * the limit true for attempts that run at the same time: none of them has failed
 * yet when the next is let in.
 */
export function refundRateLimit(key: string) {
  const existing = buckets.get(key)
  if (existing && existing.count > 0) existing.count -= 1
}

/** Forget a bucket — e.g. a successful login clearing its own failure count. */
export function clearRateLimit(key: string) {
  buckets.delete(key)
}

/** Test seam — also useful if you ever add an admin "unblock me" action. */
export function resetRateLimits() {
  buckets.clear()
}

/** Where Cloudflare calls a server from, as of January 2027: https://www.cloudflare.com/ips/ */
const CLOUDFLARE = new BlockList()
for (const range of (
  "173.245.48.0/20 103.21.244.0/22 103.22.200.0/22 103.31.4.0/22 141.101.64.0/18 108.162.192.0/18 " +
  "190.93.240.0/20 188.114.96.0/20 197.234.240.0/22 198.41.128.0/17 162.158.0.0/15 104.16.0.0/13 " +
  "104.24.0.0/14 172.64.0.0/13 131.0.72.0/22 " +
  "2400:cb00::/32 2606:4700::/32 2803:f800::/32 2405:b500::/32 2405:8100::/32 2a06:98c0::/29 2c0f:f248::/32"
).split(" ")) {
  const [start, bits] = range.split("/")
  CLOUDFLARE.addSubnet(start, Number(bits), isIP(start) === 6 ? "ipv6" : "ipv4")
}

/**
 * Best-effort client identity.
 *
 * Behind a reverse proxy the socket address is the proxy, so the forwarded
 * headers are the only signal available. They are trivially spoofable by a direct
 * caller, which is fine here: spoofing them buys a fresh bucket, i.e. exactly the
 * no-rate-limiting behaviour we had before, and never MORE than that. The
 * per-identifier limit below is what actually protects a specific account.
 *
 * With Cloudflare in front, a proxy that trusts nobody names Cloudflare for everybody: ten
 * wrong passwords of a stranger then kept the owner out as well. Cloudflare says who it is in a
 * header of its own, which counts for nothing when it comes from anywhere else.
 */
export function clientKey(req: Request): string {
  const from = plain(req.headers.get("x-forwarded-for")?.split(",")[0] || req.headers.get("x-real-ip") || "unknown")
  const version = isIP(from)
  const visitor = version && CLOUDFLARE.check(from, version === 6 ? "ipv6" : "ipv4") && req.headers.get("cf-connecting-ip")
  return network(visitor ? plain(visitor) : from)
}

/** An address of version 4 may be written as one of version 6, and that may name a network card. */
const plain = (address: string) => address.trim().replace(/^::ffff:(?=\d+\.)/i, "").replace(/%.*$/, "")

/** With version 6 every home has more addresses than anybody can count, so the home counts. */
function network(address: string): string {
  if (isIP(address) !== 6) return address
  const [head, tail] = new URL(`http://[${address}]`).hostname.slice(1, -1).split("::").map((part) => part.split(":").filter(Boolean))
  const all = tail ? [...head, ...Array(8 - head.length - tail.length).fill("0"), ...tail] : head
  return all.slice(0, 4).join(":")
}

// Tuned for a personal app: generous enough that a human fumbling their password
// never notices, tight enough that guessing is hopeless.
export const LOGIN_LIMIT = { limit: 10, windowMs: 15 * 60_000 }
export const REGISTER_LIMIT = { limit: 5, windowMs: 60 * 60_000 }
