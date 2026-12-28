import SignUpForm from "@/components/auth/SignUpForm"
import Message from "@/components/ui/Message"
import { isSignupOpen, SIGNUP_CLOSED_MESSAGE } from "@/lib/signupPolicy"

export default function SignUpPage() {
  if (isSignupOpen()) return <SignUpForm />
  return (
    <Message title="No new accounts here" action={{ label: "Sign in", href: "/auth/signin" }}>
      {SIGNUP_CLOSED_MESSAGE}
    </Message>
  )
}
