import { redirect } from "next/navigation"
import SignInForm from "@/components/auth/SignInForm"
import { isDemo } from "@/lib/demo"
import { isSignupOpen } from "@/lib/signupPolicy"
import { titled } from "@/lib/i18n/server"

export const generateMetadata = titled("Sign In")

export default function SignInPage() {
  if (isDemo()) redirect("/")
  return <SignInForm canSignUp={isSignupOpen()} />
}
