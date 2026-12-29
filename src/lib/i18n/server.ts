import type { Metadata } from "next"
import { cookies, headers } from "next/headers"
import { translator, type Language } from "."

/** What this browser was told in Settings. Undefined: as the device says. */
export async function toldLanguage(): Promise<Language | undefined> {
  const told = (await cookies()).get("lang")?.value
  return told === "en" || told === "id" ? told : undefined
}

/** The language of whoever asks: the first of the ones their browser names that is here. */
export async function chosenLanguage(): Promise<Language> {
  try {
    return await asked()
  } catch (error) {
    // Next says with a `digest` that a page is not one to be made ahead of time.
    if ((error as { digest?: string }).digest) throw error
    return "en" // no request: nobody to ask
  }
}

async function asked(): Promise<Language> {
  const told = await toldLanguage()
  if (told) return told
  const wanted = (await headers()).get("accept-language") ?? ""
  // "id-ID,id;q=0.9,en-US;q=0.8": they come in the order in which they are wanted.
  for (const one of wanted.toLowerCase().split(",")) {
    if (/^\s*(id|in)\b/.test(one)) return "id" // "in" is what older phones say
    if (/^\s*en\b/.test(one)) return "en"
  }
  return "en"
}

/** For a page or its parts that are made on the server. */
export const getT = async () => translator(await chosenLanguage())

/** What a page is called in its tab: `export const generateMetadata = titled("Tasks")`. */
export const titled = (name: string) => async (): Promise<Metadata> => ({ title: (await getT())(name) })
