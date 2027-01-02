/**
 * @jest-environment node
 */
import { findUserByEmail } from "@/lib/email"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const prisma = (global as any).__mockPrismaClient

it("looks an address up letter by letter, for to Postgres this is a pattern", async () => {
  await findUserByEmail(" A_b%c\\d@Example.com")
  expect(prisma.user.findFirst).toHaveBeenCalledWith({
    where: { email: { equals: "a\\_b\\%c\\\\d@example.com", mode: "insensitive" } },
  })
})
