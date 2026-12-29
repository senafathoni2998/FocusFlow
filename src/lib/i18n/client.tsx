"use client"

import { createContext, useContext, useMemo, type ReactNode } from "react"
import { translator, type Language, type Translator } from "."

const Speaking = createContext(translator("en"))

/** For what is not a component, such as what a note says after a request. A browser has one user. */
let current: Translator = translator("en")
export const clientT = () => current

export function LanguageProvider({ language, children }: { language: Language; children: ReactNode }) {
  const t = useMemo(() => translator(language), [language])
  if (typeof window !== "undefined") current = t
  return <Speaking value={t}>{children}</Speaking>
}

export const useT = () => useContext(Speaking)
