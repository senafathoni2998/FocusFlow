import { afterStep, MOST_COUNTED, numberToEdit, readNumber, twoWays } from "@/lib/amounts"
import { translator } from "@/lib/i18n"

it("a step stays between nothing and the most there can be, and leaves no tail of digits", () => {
  expect([afterStep(3, 2.5), afterStep(1.2, -1), afterStep(2, -5)]).toEqual([5.5, 0.2, 0])
  expect([afterStep(2_500_000, 1), afterStep(MOST_COUNTED - 1.5, 1), afterStep(MOST_COUNTED - 0.5, 1)]).toEqual([
    2_500_001, MOST_COUNTED - 0.5, MOST_COUNTED,
  ])
})

// As people type them. The phone reads the same (test/number_input_test.dart).
it.each([
  ["en", {
    "8": 8, " 8 ": 8, "1.5": 1.5, "1,5": 1.5, "42.195": 42.195, "1.500": 1.5, "0,125": 0.125, "05": 5, "1.": 1, ".5": 0.5,
    "2,500,000": 2500000, "2.500.000": 2500000, "1,500.5": 1500.5, "1.500,5": 1500.5, "02.500.000": 2500000, "-1": -1,
    "1,500": null, "": null, " ": null, "many": null, "1.2.3": null, "1,2,3": null, "-": null, "2,500,00": null, "1e3": null, "0x10": null,
  }],
  ["id", {
    "8": 8, "1.5": 1.5, "1,5": 1.5, "42,195": 42.195, "1,500": 1.5, "0.125": 0.125, "2.500.000": 2500000, "2,500,000": 2500000,
    "1.500,5": 1500.5, "1,500.5": 1500.5, "1.500": null, "10.000": null, "010.000": null, "42.195": null, "": null, "1.2.3": null,
  }],
] as const)("reads what is typed, in %s", (language, read) => {
  expect(Object.fromEntries(Object.keys(read).map((typed) => [typed, readNumber(typed, language)]))).toEqual(read)
})

it("asks about what can be read in two ways, with both of them", () => {
  const [en, id] = [translator("en"), translator("id")]
  expect(twoWays("1,500", en)).toBe("1,500 can mean 1500 or 1.5. Write one of those.")
  expect(["1.500", "2,500,000", "8", "", "many"].map((clear) => twoWays(clear, en))).toEqual([null, null, null, null, null])
  expect(twoWays("010.000", id)).toBe("10.000 bisa berarti 10000 atau 10. Tulis salah satunya.")
  expect(twoWays("42.195", id)).toBe("42.195 bisa berarti 42195 atau 42,195. Tulis salah satunya.")
  expect(twoWays("42,195", id)).toBeNull()
})

it("writes a number so that it is read as the same", () => {
  for (const language of ["en", "id"] as const) {
    for (const n of [0, 8, 1.5, 42.195, 1500, 10000, 2500000, 0.125, 1500.125]) {
      expect(readNumber(numberToEdit(n, language), language)).toBe(n)
    }
  }
  expect(numberToEdit(42.195, "id")).toBe("42,195")
})
