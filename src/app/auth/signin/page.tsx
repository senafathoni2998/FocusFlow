import SignInForm from "@/components/auth/SignInForm"
import { isSignupOpen } from "@/lib/signupPolicy"
import { titled } from "@/lib/i18n/server"

export const generateMetadata = titled("Sign In")

export default function SignInPage() {
  return <SignInForm canSignUp={isSignupOpen()} />
}
