/**
 * @jest-environment node
 */
import nextConfig from "../../../next.config"

/** What every answer carries along, for the browser. */
it("keeps other sites from showing this one in a frame, and says nothing of what it runs on", async () => {
  const [{ source, headers }] = await nextConfig.headers!()
  expect(source).toBe("/:path*")
  expect(Object.fromEntries(headers.map(({ key, value }) => [key, value]))).toEqual({
    "Content-Security-Policy": "frame-ancestors 'none'",
    "X-Frame-Options": "DENY",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
  })
  expect(nextConfig.poweredByHeader).toBe(false)
})
