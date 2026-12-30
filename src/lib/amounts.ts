import type { Language, Translator } from "@/lib/i18n"

/** What goals and habits count: books, kilometres, glasses of water, rupiah. */

/** The most that can be counted: enough for a house in rupiah. */
export const MOST_COUNTED = 1_000_000_000_000

/** How far one is after a step. As on paper: 1.2 - 1 is 0.2, and not 0.19999999999999996. */
export const afterStep = (soFar: number, step: number): number =>
  Math.max(0, Math.min(MOST_COUNTED, Number((soFar + step).toFixed(6))))

/** 2,500,000 and 1,500.5 as in English, or 2.500.000 and 1.500,5 as in Indonesian. */
const BY_COMMAS = /^\d{1,3}(?:(?:,\d{3}){2,}(?:\.\d+)?|,\d{3}\.\d+)$/
const BY_POINTS = /^\d{1,3}(?:(?:\.\d{3}){2,}(?:,\d+)?|\.\d{3},\d+)$/

/** 1,500 and 1.500: fifteen hundred, or one and a half? 0,125 leaves no doubt. */
const THOUSAND = /^[1-9]\d{0,2}([.,])\d{3}$/

/**
 * The language says which it is, but only when it speaks for a decimal: people write their
 * thousands in the way of the other as well, and nobody would see the mistake.
 */
const isUnclear = (typed: string, language: Language) => THOUSAND.exec(typed)?.[1] === (language === "id" ? "." : ",")

/** Without the nought that stood in the field: 010.000 is 10.000. */
const trimmed = (text: string) => text.trim().replace(/^0+(?=\d)/, "")

/** The number in a text field, or null when there is none or it is not clear which. As on the phone. */
export function readNumber(text: string, language: Language): number | null {
  const typed = trimmed(text)
  if (BY_COMMAS.test(typed)) return Number(typed.replace(/,/g, ""))
  if (BY_POINTS.test(typed)) return Number(typed.replace(/\./g, "").replace(",", "."))
  if (isUnclear(typed, language) || !/^-?(?:\d+[.,]?\d*|[.,]\d+)$/.test(typed)) return null
  return Number(typed.replace(",", "."))
}

/** What to say when `readNumber` could not tell which of two numbers is meant. */
export function twoWays(text: string, t: Translator): string | null {
  const typed = trimmed(text)
  if (!isUnclear(typed, t.language)) return null
  return t("{text} can mean {whole} or {part}. Write one of those.", {
    text: typed,
    whole: typed.replace(/[.,]/, ""),
    part: numberToEdit(Number(typed.replace(",", ".")), t.language),
  })
}

/** A number as it would be typed, and never rounded. */
export const numberToEdit = (n: number, language: Language): string =>
  language === "id" ? String(n).replace(".", ",") : String(n)
