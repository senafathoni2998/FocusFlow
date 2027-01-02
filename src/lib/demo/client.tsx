"use client"

import { createContext, useContext, type ReactNode } from "react"

const Demo = createContext(false)

/** Whether this is a demo, for what looks otherwise in one. */
export const useDemo = () => useContext(Demo)

export function DemoProvider({ on, children }: { on: boolean; children: ReactNode }) {
  return <Demo value={on}>{children}</Demo>
}
