import { auth } from "@/lib/auth"
import { isDemo } from "@/lib/demo"
import { tooMuch } from "@/lib/demo/limits"
import { HOME } from "@/lib/home"
import { NextResponse } from "next/server"

export const runtime = "nodejs"

export default auth((req) => {
  const { pathname } = req.nextUrl
  const isLoggedIn = !!req.auth

  // Redirect authenticated users away from auth pages
  if (isLoggedIn && (pathname.startsWith("/auth/signin") || pathname.startsWith("/auth/signup"))) {
    return NextResponse.redirect(new URL(HOME, req.url))
  }

  // Server actions, which are all that a page of the app can change something by.
  if (isDemo() && req.method === "POST")
    return tooMuch(req).then((status) => (status ? new NextResponse(null, { status }) : undefined))
})

export const config = {
  matcher: [
    "/((?!api|_next/static|_next/image|favicon.ico).*)",
    // Next.js runs a server action under any address, also one that is not there, and knows it
    // by one of these. Only for them, or an import could not be larger than 10 MB: that is all
    // of a request that is left when it has come through here.
    { source: "/:path*", has: [{ type: "header", key: "next-action" }] },
    { source: "/:path*", has: [{ type: "header", key: "content-type", value: "multipart/form-data.*" }] },
  ],
}
