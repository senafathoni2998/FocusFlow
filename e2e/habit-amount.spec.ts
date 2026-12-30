import { test, expect, type Page } from "./support/test"
import { closeDb, readAmounts, seed } from "./support/db"
import { signIn, signInAsPhone } from "./support/board"

/** Typing in how much of a habit was done, where + would have to be pressed 250 times. */

test.afterAll(async () => {
  await closeDb()
})

const amount = (page: Page, now: string) => page.getByRole("button", { name: `${now} Enter an amount`, exact: true })

test("what is typed is added, or is all of it, whatever the phone has counted meanwhile", async ({ page, request }) => {
  await seed([])
  const headers = await signInAsPhone(request)
  const walk = { name: "Walk", goalType: "amount", targetAmount: 10_000, unit: "steps" }
  const { habit } = await (await request.post("/api/v1/habits", { headers, data: walk })).json()
  const onPhone = (data: object) => request.post(`/api/v1/habits/${habit.id}/checkin`, { headers, data })
  await onPhone({ delta: 3000 })
  await signIn(page)
  await page.goto("/habits")

  await amount(page, "3,000/10,000 steps").click()
  await page.keyboard.type("1500")
  await page.keyboard.press("Enter")
  await expect(amount(page, "4,500/10,000 steps")).toBeVisible()
  await expect.poll(() => readAmounts("Walk")).toEqual([4500])

  // The box says 4,500 for as long as it is open. The page around it can hear of these.
  await amount(page, "4,500/10,000 steps").click()
  await onPhone({ delta: 500 })
  await page.keyboard.type("7500")
  await page.getByRole("button", { name: "Make it 7,500 steps" }).click()
  await expect(amount(page, "7,500/10,000 steps")).toBeVisible()
  await expect.poll(() => readAmounts("Walk")).toEqual([7500])
})

test("on Today too, in parts of a litre, and back to nothing", async ({ page, request }) => {
  await seed([])
  const headers = await signInAsPhone(request)
  await request.post("/api/v1/habits", { headers, data: { name: "Water", goalType: "amount", targetAmount: 1.5, unit: "l" } })
  await signIn(page)

  await amount(page, "0/1.5 l").click()
  await page.keyboard.type("0.25")
  await page.getByRole("button", { name: "Add, makes 0.25 l" }).click()
  await expect(amount(page, "0.25/1.5 l")).toBeVisible()
  await page.getByRole("button", { name: "Increase Water" }).click()
  await expect(amount(page, "1.25/1.5 l")).toBeVisible()
  await expect.poll(() => readAmounts("Water")).toEqual([1.25])

  await amount(page, "1.25/1.5 l").click()
  await page.keyboard.type("0")
  await page.getByRole("button", { name: "Make it 0 l" }).click()
  await expect(amount(page, "0/1.5 l")).toBeVisible()
  await expect.poll(() => readAmounts("Water")).toEqual([])
})

test.describe("for who reads Indonesian", () => {
  test.use({ locale: "id-ID" })

  test("ten thousand is not ten, in a target, in savings and in the box", async ({ page }) => {
    await seed([])
    await signIn(page)

    await page.goto("/habits")
    await page.getByRole("button", { name: "+ Kebiasaan baru" }).click()
    await page.getByLabel("Nama *").fill("Jalan kaki")
    await page.getByLabel("Sasaran").selectOption("amount")
    await page.getByLabel("Satuan").fill("langkah")
    const target = page.getByLabel("Target")
    await target.clear()
    await target.pressSequentially("10.000")
    await expect(page.getByText("10.000 bisa berarti 10000 atau 10. Tulis salah satunya.")).toBeVisible()
    await target.fill("10000")
    await page.getByRole("button", { name: "Buat kebiasaan" }).click()
    await page.getByRole("button", { name: "0/10.000 langkah Isi jumlahnya" }).click()
    await page.keyboard.type("7.500,5")
    await page.getByRole("button", { name: "Tambah, jadi 7.500,5 langkah" }).click()
    await expect.poll(() => readAmounts("Jalan kaki")).toEqual([7500.5])

    await page.goto("/goals")
    await page.getByRole("button", { name: "+ Tujuan baru" }).click()
    await page.getByLabel("Judul *").fill("Dana darurat")
    await page.getByLabel("Kemajuan", { exact: true }).selectOption("numeric")
    await page.getByLabel("Sejauh ini").fill("2.500.000")
    await page.getByLabel("Target").fill("10.000.000")
    await page.getByLabel("Satuan").fill("rupiah")
    await page.getByRole("button", { name: "Buat tujuan" }).click()
    await expect(page.getByText("2.500.000/10.000.000 rupiah")).toBeVisible()
  })
})
