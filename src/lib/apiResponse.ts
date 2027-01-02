import { NextResponse } from "next/server"
import { z } from "zod"
import { readAtMost } from "@/lib/readAtMost"

/**
 * Shared helpers for the mobile REST API under `/api/v1/*`.
 *
 * The web app talks to the backend through Next.js Server Actions; native clients
 * (the Flutter app) can't invoke those, so these routes expose the same domain
 * logic as plain JSON over HTTP. Responses use a consistent envelope:
 *   success -> the resource/collection directly (e.g. `{ task }`, `{ tasks }`)
 *   failure -> `{ error: string, details?: unknown }` with an HTTP status.
 */

/** A thrown error that carries an HTTP status, caught by `handleRoute`. */
export class ApiError extends Error {
  status: number
  details?: unknown
  /** Seconds to advertise via Retry-After (429s only). */
  retryAfter?: number
  constructor(status: number, message: string, details?: unknown) {
    super(message)
    this.name = "ApiError"
    this.status = status
    this.details = details
  }
}

export const unauthorized = (msg = "Unauthorized") => new ApiError(401, msg)
export const notFound = (msg = "Not found") => new ApiError(404, msg)
export const forbidden = (msg = "Forbidden") => new ApiError(403, msg)
export const badRequest = (msg = "Invalid input", details?: unknown) =>
  new ApiError(400, msg, details)

/** 429 carrying the seconds until the caller may retry. */
export function tooManyRequests(retryAfter: number, msg = "Too many attempts. Try again later.") {
  const err = new ApiError(429, msg)
  err.retryAfter = retryAfter
  return err
}

/** JSON success response. */
export function ok<T>(data: T, status = 200): NextResponse {
  return NextResponse.json(data as Record<string, unknown>, { status })
}

/** JSON error response. */
export function fail(message: string, status = 400, details?: unknown): NextResponse {
  return NextResponse.json(details ? { error: message, details } : { error: message }, {
    status,
  })
}

/**
 * Wrap a route handler so thrown `ApiError`s (and Zod validation errors) become
 * clean JSON responses instead of unhandled 500s. Any other error is logged and
 * returned as a generic 500 so internals never leak to the client.
 */
export function handleRoute(
  fn: (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<NextResponse>
) {
  return async (
    req: Request,
    ctx: { params: Promise<Record<string, string>> }
  ): Promise<NextResponse> => {
    try {
      return await fn(req, ctx)
    } catch (error) {
      if (error instanceof ApiError) {
        const res = fail(error.message, error.status, error.details)
        if (error.retryAfter != null) {
          res.headers.set("Retry-After", String(error.retryAfter))
        }
        return res
      }
      if (error instanceof z.ZodError) {
        return fail("Invalid input", 400, error.errors)
      }
      console.error("[api/v1] Unhandled error:", error)
      return fail("Internal server error", 500)
    }
  }
}

/** What Next.js lets a page send as well. */
const MOST = 1024 * 1024
/** Where no account is needed. Nothing there takes more than an email, a password and a name. */
export const WITHOUT_ACCOUNT = 16 * 1024

/** Parse a request JSON body: 400 when it is malformed or empty, 413 when it is too large. */
export async function readJson(req: Request, max = MOST): Promise<unknown> {
  const sent = typeof req.body?.getReader === "function" ? await readAtMost(req, max) : undefined
  if (sent === null) throw new ApiError(413, "That is too much at once.")
  try {
    return sent === undefined ? await req.json() : JSON.parse(sent)
  } catch {
    throw badRequest("Malformed JSON body")
  }
}

/** What `readJson` did not take, for a route that is not in `handleRoute`. */
export function refuse(error: unknown): NextResponse {
  return error instanceof ApiError ? fail(error.message, error.status) : fail("Malformed JSON body")
}
