/**
 * A demo: whoever comes gets an account of their own for three hours, with sample data and
 * without a password. A whole server is one, or is not, and one that is holds nothing else.
 * docs/DEPLOY.md says how to run one.
 */

/** What the address of every account in a demo ends with. There are none like it: RFC 2606. */
export const DEMO_MAIL = "@demo.invalid"
export const DEMO_MS = 3 * 60 * 60_000

/** For what would let a stranger use the server for something else. */
export const NOT_IN_DEMO = "Not available in the demo."

// Pages, routes and the middleware are built apart from each other. They share the process.
const server = globalThis as { demoIsOpen?: boolean }

export const isDemo = () => server.demoIsOpen === true
export const setDemo = (open: boolean) => void (server.demoIsOpen = open)

/** When the demo of this session is over, in epoch ms. Undefined where there is none. */
export const demoEnds = (session: { signedInAt?: number } | null) =>
  isDemo() && session?.signedInAt ? session.signedInAt + DEMO_MS : undefined
