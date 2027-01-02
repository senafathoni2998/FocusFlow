/**
 * @jest-environment node
 */
import webpush from "web-push"
import { pushAddress } from "@/lib/pushAddress"
import { saveSubscription } from "@/lib/services/pushService"
import { sendPush } from "@/lib/webPush"

jest.mock("web-push", () => ({ __esModule: true, default: { setVapidDetails: jest.fn(), sendNotification: jest.fn() } }))

/** As the browsers give them. */
const THEIRS = [
  "https://fcm.googleapis.com/fcm/send/dXq:APA91bH-x_y",
  "https://jmt17.google.com/fcm/send/dXq:APA91bH-x_y",
  "https://updates.push.services.mozilla.com/wpush/v2/gAAAAABn-x_y",
  "https://web.push.apple.com/QGuQyavXutnMH-x_y",
  "https://wns2-pn1p.notify.windows.com/w/?token=BQYAAAB%2bx%3d",
]
const OTHERS = [
  "https://127.0.0.1:5432/",
  "https://[::1]/",
  "https://traefik/",
  "https://10.0.0.5/fcm.googleapis.com/",
  "http://fcm.googleapis.com/fcm/send/a",
  "https://fcm.googleapis.com:8443/fcm/send/a",
  "https://fcm.googleapis.com@10.0.0.5/",
  "https://fcm.googleapis.com:x@10.0.0.5/",
  "https://10.0.0.5#@fcm.googleapis.com/",
  "https://10.0.0.5\\@fcm.googleapis.com/",
  "https://fcm.googleapis.com.example.com/",
  "https://xfcm.googleapis.com/",
  "https://storage.googleapis.com/somebody/file",
  "https://xnotify.windows.com/w/",
  "fcm.googleapis.com",
  "",
]
const keys = { p256dh: "k", auth: "a" }

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const prisma = (global as any).__mockPrismaClient
const send = webpush.sendNotification as jest.Mock

beforeEach(() => {
  Object.assign(process.env, { VAPID_PUBLIC_KEY: "public", VAPID_PRIVATE_KEY: "private" })
  send.mockReset().mockResolvedValue({})
  prisma.pushSubscription = { upsert: jest.fn().mockResolvedValue({ id: "s1" }) }
  jest.spyOn(console, "warn").mockImplementation(() => {})
})
afterEach(() => {
  delete process.env.VAPID_PUBLIC_KEY
  delete process.env.VAPID_PRIVATE_KEY
  jest.restoreAllMocks()
})

it("knows the push services of the browsers, and takes nothing else for one", () => {
  expect(THEIRS.map(pushAddress)).toEqual(THEIRS)
  expect(OTHERS.filter(pushAddress)).toEqual([])
})

it("calls the address as it was read, and not as it was written", async () => {
  // Two readers of the same address need not agree on whose it is.
  await sendPush({ endpoint: "https://FCM.googleapis.com\\fcm/send/../send/a", ...keys }, {})
  expect(send.mock.calls[0][0].endpoint).toBe("https://fcm.googleapis.com/fcm/send/a")
})

it("keeps no other address, so the server can't be sent to one in its own network", async () => {
  for (const endpoint of OTHERS.filter((other) => URL.canParse(other)))
    await expect(saveSubscription("u1", { endpoint, keys })).rejects.toMatchObject({
      status: 400,
      message: "FocusFlow doesn't know the push service of this browser.",
    })
  expect(prisma.pushSubscription.upsert).not.toHaveBeenCalled()
  // For whoever runs the server, in case it is a real one.
  expect(console.warn).toHaveBeenCalledWith("[push] Not a push service that is known here: traefik")

  await expect(saveSubscription("u1", { endpoint: THEIRS[0], keys })).resolves.toEqual({ success: true, id: "s1" })
})

it("does not call one that was kept before that was looked at, and leaves its reminders to others", async () => {
  expect(await sendPush({ endpoint: "https://10.0.0.5/", ...keys }, {})).toMatchObject({ status: "failed" })
  expect(send).not.toHaveBeenCalled()
  expect(await sendPush({ endpoint: THEIRS[0], ...keys }, {})).toEqual({ status: "sent" })
})
