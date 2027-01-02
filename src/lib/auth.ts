import NextAuth from "next-auth"
import Credentials from "next-auth/providers/credentials"
import { compare } from "bcryptjs"
import { findUserByEmail, NO_ACCOUNT, normalizeEmail } from "./email"
import { verifyAccessToken } from "./apiAuth"
import { endDemo, startDemo } from "./demo/server"
import { clearRateLimit, clientKey, rateLimit, refundRateLimit, LOGIN_LIMIT } from "./rateLimit"
import { isSignedIn } from "./signedIn"
import { z } from "zod"

export const { handlers, signIn, signOut, auth, unstable_update } = NextAuth({
  providers: [
    Credentials({
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" }
      },
      authorize: async (credentials, request) => {
        // From before the password is looked at: it may be changed while that is done.
        const since = Date.now()
        const parsedCredentials = z
          .object({ email: z.string().trim().email(), password: z.string().min(6) })
          .safeParse(credentials)

        if (!parsedCredentials.success) return null

        const { email, password } = parsedCredentials.data

        // Throttle before touching bcrypt. Returning null (rather than throwing)
        // keeps the response identical to a wrong password, so the limiter can't
        // be used to probe which accounts exist — and the caller simply sees the
        // normal "invalid credentials" path until the window resets.
        const ipKey = `login:ip:${request instanceof Request ? clientKey(request) : "unknown"}`
        const acctKey = `login:acct:${normalizeEmail(email)}`
        if (!rateLimit(ipKey, LOGIN_LIMIT).allowed) return null
        if (!rateLimit(acctKey, LOGIN_LIMIT).allowed) return null

        // Case-insensitive: the address the user types is not guaranteed to match
        // the case stored at signup.
        const user = await findUserByEmail(email)

        const passwordsMatch = await compare(password, user?.password ?? NO_ACCOUNT)
        if (!user || !passwordsMatch) return null

        // A sign-in that worked does not count here. It used to, so the owner's
        // own sign-ins plus a few of a stranger's guesses locked them out with
        // the right password. The IP gets back this one attempt and no more, or
        // a host could wipe its record by signing in to an account of its own.
        refundRateLimit(ipKey)
        clearRateLimit(acctKey)

        return { id: user.id, email: user.email, name: user.name, since }
      }
    }),
    // For a visitor of a demo. It can be asked for without the button as well, so what
    // limits it is in startDemo. On any other server that gives nobody anything.
    Credentials({ id: "demo", credentials: {}, authorize: (_, request) => startDemo(request) })
  ],
  pages: {
    signIn: "/auth/signin"
  },
  session: {
    strategy: "jwt"
  },
  events: {
    signOut: async (message) => {
      if ("token" in message) await endDemo(message.token?.id as string | undefined)
    }
  },
  callbacks: {
    async jwt({ token, user, session }) {
      if (user) {
        token.id = user.id
        token.signedInAt = user.since ?? Date.now()
        return token
      }
      // One from before that was kept goes by when it was made. However often it is asked,
      // it has to be the same: the tries at the password are counted by it.
      let at = (token.signedInAt as number | undefined) ?? (token.iat ?? 0) * 1000
      // A browser that has signed out all the others goes on with a new cookie (the route
      // sign-out-others). Whoever has a cookie can ask for one, also with one that is over:
      // what counts is a token of the same user, which only the server can make.
      const given = session?.renewed && (await verifyAccessToken(session.renewed).catch(() => null))
      if (given && given.userId === token.id) at = given.since
      try {
        const account = await isSignedIn(token.id as string, at)
        return account && { ...token, name: account.name, signedInAt: at }
      } catch (error) {
        // The database is down. That signs nobody out. Nor does it sign anybody in: the
        // token is made again after this, and would be from today.
        console.error("Session error:", error)
        return { ...token, signedInAt: at }
      }
    },
    async session({ session, token }) {
      if (token && session.user) {
        session.user.id = token.id as string
        session.signedInAt = token.signedInAt as number
      }
      return session
    }
  }
})
