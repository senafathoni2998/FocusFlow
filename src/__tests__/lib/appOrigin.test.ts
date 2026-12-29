import { appOrigin } from "@/lib/appOrigin"

const env = { ...process.env }
afterEach(() => {
  process.env = { ...env }
})
beforeEach(() => {
  delete process.env.AUTH_URL
  delete process.env.NEXTAUTH_URL
})

const request = new Headers({ host: "app:3000", "x-forwarded-host": "flow.example", "x-forwarded-proto": "https, http" })

it("is the address that sign-in is told, whatever the request says", () => {
  process.env.NEXTAUTH_URL = "https://set.example/"
  expect(appOrigin(request)).toBe("https://set.example")
  process.env.AUTH_URL = "https://auth.example/api/auth"
  expect(appOrigin(request)).toBe("https://auth.example")
})

it("is otherwise what the proxy says the browser asked for", () => {
  expect(appOrigin(request)).toBe("https://flow.example")
  expect(appOrigin(new Headers({ host: "nas:3000", "x-forwarded-proto": "http" }))).toBe("http://nas:3000")
  expect(appOrigin(new Headers({ host: "flow.example" }))).toBe("https://flow.example")
})

it("is not the localhost of docker-compose.yml for whoever came by another name", () => {
  process.env.NEXTAUTH_URL = "http://localhost:3000"
  expect(appOrigin(request)).toBe("https://flow.example")
  expect(appOrigin(new Headers({ host: "localhost:3141", "x-forwarded-proto": "http" }))).toBe("http://localhost:3000")
  expect(appOrigin(new Headers())).toBe("http://localhost:3000")
})
