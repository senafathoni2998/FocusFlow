import SignUpForm from "@/components/auth/SignUpForm"
import SignUpClosed from "@/components/auth/SignUpClosed"
import { isSignupOpen, SIGNUP_CLOSED_MESSAGE } from "@/lib/signupPolicy"
import { titled } from "@/lib/i18n/server"

export const generateMetadata = titled("Sign Up")

export default function SignUpPage() {
  if (isSignupOpen()) return <SignUpForm />
  return <SignUpClosed why={SIGNUP_CLOSED_MESSAGE} />
}
