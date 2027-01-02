/**
 * @jest-environment node
 *
 * Unit tests for src/app/api/auth/[...nextauth]/route.ts
 *
 * Tests cover:
 * - Handler exports
 * - GET and POST method availability
 * - how much can be sent
 */

// The Request of jest.setup.js can't be the base of the real one.
jest.mock("next/server", () => ({
  NextRequest: class {
    constructor(url: string, init: object) {
      Object.assign(this, { url, ...init })
    }
  },
}))

// Mock the auth library to avoid actual NextAuth initialization
jest.mock("@/lib/auth", () => ({
  handlers: {
    GET: jest.fn((req: Request) => new Response(JSON.stringify({ method: "GET" }), {
      status: 200,
      headers: { "content-type": "application/json" }
    })),
    POST: jest.fn((req: Request) => new Response(JSON.stringify({ method: "POST" }), {
      status: 200,
      headers: { "content-type": "application/json" }
    }))
  }
}))

import type { NextRequest } from "next/server"
import { GET, POST } from "@/app/api/auth/[...nextauth]/route"
import { handlers } from "@/lib/auth"

describe("NextAuth Route Handler", () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  describe("Handler Exports", () => {
    it("should export GET handler", () => {
      expect(GET).toBeDefined()
      expect(typeof GET).toBe("function")
    })

    it("should export POST handler", () => {
      expect(POST).toBeDefined()
      expect(typeof POST).toBe("function")
    })

    it("should export handlers from lib/auth", () => {
      expect(handlers).toBeDefined()
      expect(handlers.GET).toBeDefined()
      expect(handlers.POST).toBeDefined()
    })
  })

  describe("GET Handler", () => {
    it("should be the same as handlers.GET", () => {
      // The route exports the handlers directly, so they should match
      expect(GET).toBe(handlers.GET)
    })

    it("should be callable", async () => {
      const mockRequest = new Request("http://localhost:3000/api/auth/signin")

      const response = await GET(mockRequest)
      const data = await response.json()

      expect(response).toBeInstanceOf(Response)
      expect(data.method).toBe("GET")
    })
  })

  describe("POST Handler", () => {
    const post = (body: string) =>
      POST({
        url: "http://localhost:3000/api/auth/callback/credentials",
        headers: new Headers({ "content-type": "application/x-www-form-urlencoded" }),
        body: new ReadableStream({ start: (to) => (to.enqueue(new TextEncoder().encode(body)), to.close()) }),
      } as unknown as NextRequest)

    it("hands on what was sent", async () => {
      const response = await post("email=a%40x.com&password=secret")
      expect((await response.json()).method).toBe("POST")
      const [request] = (handlers.POST as jest.Mock).mock.calls[0]
      expect(request).toMatchObject({
        url: "http://localhost:3000/api/auth/callback/credentials",
        method: "POST",
        body: "email=a%40x.com&password=secret",
      })
      expect(request.headers.get("content-type")).toBe("application/x-www-form-urlencoded")
    })

    it("refuses what is more than any sign-in takes", async () => {
      expect((await post("x".repeat(16 * 1024 + 1))).status).toBe(413)
      expect(handlers.POST).not.toHaveBeenCalled()
      expect((await post("x".repeat(16 * 1024))).status).toBe(200)
    })
  })

  describe("Handler Behavior", () => {
    it("should handle GET requests for NextAuth", async () => {
      const mockRequest = new Request("http://localhost:3000/api/auth/signin")

      const response = await GET(mockRequest)

      expect(response.status).toBe(200)
    })
  })

  describe("NextAuth Integration", () => {
    it("should use the handlers from auth configuration", () => {
      // Verify the route is using the configured handlers
      expect(typeof handlers.GET).toBe("function")
      expect(typeof handlers.POST).toBe("function")
    })

    it("should export both HTTP method handlers", () => {
      const exports = { GET, POST }

      expect(exports.GET).toBeDefined()
      expect(exports.POST).toBeDefined()
      expect(Object.keys(exports)).toHaveLength(2)
    })
  })
})
