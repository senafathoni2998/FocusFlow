import { defineConfig } from "@playwright/test"
import webpush from "web-push"
import { DATABASE_URL } from "./e2e-demo/db"
import base from "./playwright.config"

/**
 * The tests of a demo. It takes a server of its own, which is nothing else, and a database
 * that holds nothing else either.
 *
 *   createdb -O focusflow focusflow_e2e_demo     # once
 *   npm run test:e2e:demo
 */
const PORT = Number(process.env.E2E_DEMO_PORT ?? 3101)
const BASE_URL = `http://localhost:${PORT}`
const server = [base.webServer!].flat()[0]
const push = webpush.generateVAPIDKeys()

export default defineConfig({
  ...base,
  testDir: "./e2e-demo",
  use: { ...base.use, baseURL: BASE_URL },
  webServer: {
    ...server,
    command: "npx prisma migrate deploy && npx next build && npx next start --keepAliveTimeout 120000 -p " + PORT,
    url: BASE_URL,
    env: {
      ...server.env,
      DATABASE_URL,
      NEXTAUTH_URL: BASE_URL,
      AUTH_URL: BASE_URL,
      DEMO: "true",
      // All that it may have, and is not to use.
      ALLOW_SIGNUP: "true",
      GROQ_API_KEY: "not-a-key",
      VAPID_PUBLIC_KEY: push.publicKey,
      VAPID_PRIVATE_KEY: push.privateKey,
      CRON_SECRET: "e2e-secret-not-for-production",
    },
  },
})
