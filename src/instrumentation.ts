/** Next.js calls this once, before the server answers anybody. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || !process.env.DEMO) return
  const { openDemo } = await import("@/lib/demo/server")
  await openDemo()
}
