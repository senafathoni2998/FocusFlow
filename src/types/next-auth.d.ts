import "next-auth"

declare module "next-auth" {
  interface Session {
    /** Epoch ms. It tells this browser from the others of the user. */
    signedInAt?: number
    user: {
      id: string
      email: string
      name?: string | null
    }
  }

  interface User {
    id: string
    email: string
    name?: string | null
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id: string
    /** Epoch ms. */
    signedInAt?: number
  }
}
