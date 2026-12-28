import SignInForm from "@/components/auth/SignInForm"
import { isSignupOpen } from "@/lib/signupPolicy"

export default function SignInPage() {
  return <SignInForm canSignUp={isSignupOpen()} />
}
