"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { globalSearch, type SearchHit } from "@/app/actions/search"
import { answered } from "@/lib/answered"
import { openTask } from "@/lib/openTask"
import Modal from "@/components/ui/Modal"
import { useT } from "@/lib/i18n/client"

/**
 * Cmd/Ctrl-K search across tasks, goals, habits and lists.
 *
 * Mounted once in the layout so it is reachable from anywhere — the point is to
 * stop the user having to first work out WHICH section a thing lives in before
 * they can look for it.
 *
 * A task opens where the user is, a step with its task. A list jumps to that list, and
 * goals and habits to their board.
 */

const TYPE_LABEL: Record<SearchHit["type"], string> = {
  task: "Task",
  goal: "Goal",
  habit: "Habit",
  list: "List",
}

const OPEN = "open-search"

/** For whoever has no Ctrl key, such as a phone. */
export const openSearch = () => void window.dispatchEvent(new Event(OPEN))

export default function CommandPalette() {
  const router = useRouter()
  const t = useT()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [hits, setHits] = useState<SearchHit[]>([])
  const [active, setActive] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  // Guards against an earlier, slower response overwriting a newer one.
  const seqRef = useRef(0)

  // Global hotkey.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        // Not in front of another dialog. A hit leaves the page, and what was typed in there
        // was gone with it, without the question that closing it asks.
        setOpen((o) => !o && !document.querySelector("[aria-modal]"))
      }
    }
    const onAsked = () => setOpen(true)
    window.addEventListener("keydown", onKey)
    window.addEventListener(OPEN, onAsked)
    return () => {
      window.removeEventListener("keydown", onKey)
      window.removeEventListener(OPEN, onAsked)
    }
  }, [])

  useEffect(() => {
    if (open) {
      setQuery("")
      setHits([])
      setActive(0)
    }
  }, [open])

  // Debounced search.
  useEffect(() => {
    if (!open) return
    const q = query.trim()
    if (q.length < 2) {
      setHits([])
      setLoading(false)
      return
    }
    setLoading(true)
    const seq = ++seqRef.current
    const wait = setTimeout(async () => {
      const res = await answered(globalSearch(q))
      if (seq !== seqRef.current) return
      setHits("error" in res ? [] : res)
      setError("error" in res ? res.error : "")
      setActive(0)
      setLoading(false)
    }, 250)
    return () => clearTimeout(wait)
  }, [query, open])

  const go = useCallback(
    (hit: SearchHit) => {
      setOpen(false)
      switch (hit.type) {
        case "task":
          openTask(hit.id)
          break
        case "list":
          router.push(`/tasks?list=${encodeURIComponent(hit.id)}`)
          break
        case "goal":
          router.push("/goals")
          break
        case "habit":
          router.push("/habits")
          break
      }
    },
    [router]
  )

  const onInputKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault()
      setActive((i) => (hits.length ? (i + 1) % hits.length : 0))
    } else if (e.key === "ArrowUp") {
      e.preventDefault()
      setActive((i) => (hits.length ? (i - 1 + hits.length) % hits.length : 0))
    } else if (e.key === "Enter" && hits[active] && !loading) {
      e.preventDefault()
      go(hits[active])
    }
  }

  if (!open) return null

  return (
    <Modal
      label={t("Search")}
      onClose={() => setOpen(false)}
      className="max-w-xl self-start mt-[calc(12vh-1rem)]"
    >
      <input
        autoFocus
        type="text"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={onInputKey}
        placeholder={t("Search tasks, goals, habits, lists…")}
        aria-label={t("Search everything")}
        className="w-full px-4 py-3 text-base outline-none border-b border-gray-100 text-gray-800 placeholder:text-gray-400"
      />

      <div className="max-h-80 overflow-y-auto">
        {query.trim().length < 2 ? (
          <p className="px-4 py-6 text-sm text-gray-400">
            {t("Type at least two characters.")}
          </p>
        ) : loading ? (
          <p className="px-4 py-6 text-sm text-gray-400">{t("Searching…")}</p>
        ) : hits.length === 0 ? (
          <p className="px-4 py-6 text-sm text-gray-400">{error ? t.said(error) : t("No matches.")}</p>
        ) : (
          <ul role="listbox" className="py-1">
            {hits.map((hit, i) => (
              <li key={`${hit.type}-${hit.id}`}>
                <button
                  type="button"
                  role="option"
                  aria-selected={i === active}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => go(hit)}
                  className={`w-full text-left px-4 py-2 flex items-center gap-3 ${
                    i === active ? "bg-primary-50" : "hover:bg-gray-50"
                  }`}
                >
                  <span className="text-lg w-6 text-center" aria-hidden="true">
                    {hit.icon ?? ""}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm text-gray-800 truncate">
                      {hit.title}
                    </span>
                    {hit.subtitle && (
                      <span className="block text-xs text-gray-400">{hit.subtitle}</span>
                    )}
                  </span>
                  <span className="text-[10px] uppercase tracking-wide text-gray-400">
                    {t(TYPE_LABEL[hit.type])}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="px-4 py-2 border-t border-gray-100 text-[11px] text-gray-400 flex gap-4">
        <span>{t("↑↓ navigate")}</span>
        <span>{t("↵ open")}</span>
        <span>{t("esc close")}</span>
      </div>
    </Modal>
  )
}
