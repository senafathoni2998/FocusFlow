import { literally } from "@/lib/literally"
import { prisma } from "@/lib/prisma"

/**
 * Email is a case-insensitive identifier in practice, but `User.email` is a plain
 * `@unique` Postgres column, which compares case-SENSITIVELY. Without the helpers
 * below, signing up as `Sena@Gmail.com` and later logging in as `sena@gmail.com`
 * fails with "Invalid email or password", and two accounts differing only in case
 * can both be created.
 */

/** Canonical form written to new rows. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

/**
 * Look up a user by email ignoring case, so rows written before normalization
 * (which may carry mixed case) stay reachable. Postgres-only (`mode: "insensitive"`),
 * which matches this app's only supported database.
 */
export function findUserByEmail(email: string) {
  return prisma.user.findFirst({
    where: { email: { equals: literally(normalizeEmail(email)), mode: "insensitive" } },
  })
}

/**
 * To compare a password with when there is no account. That takes as long as with one, or the
 * time until the answer would say whether there is. The right password does not exist.
 */
export const NO_ACCOUNT = "$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy"
