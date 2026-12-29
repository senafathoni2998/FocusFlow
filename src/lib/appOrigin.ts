const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:|$)/

/**
 * The address people reach the app at, for links that leave it: what it was told, as
 * for signing in (next-auth), or else what the proxy says the browser asked for. The
 * address of the request itself is the container's.
 *
 * docker-compose.yml tells it localhost when nobody has set anything. That is no address
 * for whoever came by another.
 */
export function appOrigin(headers: Headers): string {
  const set = process.env.AUTH_URL || process.env.NEXTAUTH_URL
  const told = set ? new URL(set) : null
  const host = headers.get("x-forwarded-host") ?? headers.get("host") ?? ""
  if (told && (!LOCAL.test(told.host) || !host || LOCAL.test(host))) return told.origin
  const proto = headers.get("x-forwarded-proto")?.split(",")[0] || "https"
  return `${proto}://${host}`
}
