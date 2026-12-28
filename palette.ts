/**
 * The colours of the interface, on a light and on a dark screen.
 *
 * A class says what something is, such as `text-gray-600` for what matters less, and not
 * which colour that is. So there are three sets: a pale blue is a background behind blue
 * text in the light and would be glaring in the dark, where the two change places. What is
 * the same in both, like the fill of a button under white text, is not listed for the dark.
 */

type Shades = Record<string, string>
type Colours = Record<string, string | Shades>

export const LIGHT = {
  white: "#ffffff",
  gray: {
    50: "#f9fafb", 100: "#f3f4f6", 200: "#e5e7eb", 300: "#d1d5db", 400: "#9ca3af",
    500: "#6b7280", 600: "#4b5563", 700: "#374151", 800: "#1f2937", 900: "#111827",
  },
  primary: {
    50: "#f0f9ff", 100: "#e0f2fe", 200: "#bae6fd", 300: "#7dd3fc", 400: "#38bdf8",
    500: "#0ea5e9", 600: "#0284c7", 700: "#0369a1", 800: "#075985", 900: "#0c4a6e",
  },
  success: {
    50: "#f0fdf4", 100: "#dcfce7", 200: "#bbf7d0", 300: "#86efac", 400: "#4ade80",
    500: "#22c55e", 600: "#16a34a", 700: "#15803d", 800: "#166534", 900: "#14532d",
  },
  warning: {
    50: "#fffbeb", 100: "#fef3c7", 200: "#fde68a", 300: "#fcd34d", 400: "#fbbf24",
    500: "#f59e0b", 600: "#d97706", 700: "#b45309", 800: "#92400e", 900: "#78350f",
  },
  danger: {
    50: "#fef2f2", 100: "#fee2e2", 200: "#fecaca", 300: "#fca5a5", 400: "#f87171",
    500: "#ef4444", 600: "#dc2626", 700: "#b91c1c", 800: "#991b1b", 900: "#7f1d1d",
  },
} satisfies Colours

type Sets = Record<"bg" | "text" | "line", Colours>

/** In the light, only where the usual one could not be read: 4.5 to 1 is the least. */
const LIGHT_TOO: Sets = {
  bg: { primary: { 600: "#0277b3" } },
  text: {
    gray: { 400: "#666d7a", 500: "#666d7a" },
    primary: { 600: "#0274ae", 700: "#03649a" },
    success: { 600: "#137a39", 700: "#126c34" },
    warning: { 600: "#b45309" },
  },
  line: {},
}

/** What is another colour in the dark, as a background, as text and as a line. */
const DARK: Sets = {
  bg: {
    white: "#18212f",
    gray: {
      50: "#0f1623", 100: "#222d3d", 200: "#2e3b4e", 300: "#475569", 400: "#7c8aa0",
      700: "#cbd5e1", 800: "#334155", 900: "#334155",
    },
    primary: { 50: "#0d2a3f", 100: "#0f3a57", 200: "#125077" },
    success: { 50: "#10291c", 100: "#143a26", 200: "#1b5236" },
    warning: { 50: "#2e2310", 100: "#3f2f10", 200: "#5a4210" },
    danger: { 50: "#331a1d", 100: "#4a2023", 200: "#6b2a2e" },
  },
  text: {
    gray: {
      200: "#334155", 300: "#64748b", 400: "#93a1b5", 500: "#9fabbc",
      600: "#aeb9c8", 700: "#cbd5e1", 800: "#e2e8f0", 900: "#f1f5f9",
    },
    primary: { 600: "#4cc3f9", 700: "#6bcdfa", 800: "#a5e0fd", 900: "#d5f0fe" },
    success: { 600: "#4ade80", 700: "#6ee7a0", 800: "#a7f3c4" },
    warning: { 600: "#fbbf24", 700: "#fcd34d", 800: "#fde68a" },
    danger: { 600: "#f98080", 700: "#fca5a5", 800: "#fecaca" },
  },
  line: {
    white: "#18212f",
    gray: { 100: "#222d3d", 200: "#2b3748", 300: "#445369", 400: "#64748b", 500: "#8b99ad" },
    primary: { 200: "#125077", 600: "#4cc3f9" },
    success: { 200: "#1b5236", 600: "#4ade80" },
    warning: { 200: "#5a4210", 300: "#7c5a14", 600: "#fbbf24" },
    danger: { 200: "#5c2529", 300: "#8a3439", 500: "#f87171", 600: "#f87171" },
  },
}

type Kind = keyof Sets

/** "#0284c7" as "2 132 199", for a class to add how see-through it is. */
const parts = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)).join(" ")

const flat = (kind: Kind, colours: Colours) =>
  Object.fromEntries(
    Object.entries(colours).flatMap(([name, shades]) =>
      typeof shades === "string"
        ? [[`--${kind}-${name}`, parts(shades)]]
        : Object.entries(shades).map(([shade, hex]) => [`--${kind}-${name}-${shade}`, parts(hex)]),
    ),
  )

const variables = (sets: Sets): Record<string, string> =>
  Object.assign({}, ...(Object.keys(sets) as Kind[]).map((kind) => flat(kind, sets[kind])))

const light = {
  "color-scheme": "light",
  ...variables({ bg: LIGHT, text: LIGHT, line: LIGHT }),
  ...variables(LIGHT_TOO),
}
// The fill of a button is the same in both.
const dark = { "color-scheme": "dark", ...variables(DARK) }

/** The styles that say which colour is which. Without a choice it is as on the device. */
export const THEMES = {
  ":root": light,
  ':root[data-theme="dark"]': dark,
  "@media (prefers-color-scheme: dark)": { ":root:not([data-theme])": dark },
}

/** For Tailwind: every colour by its variable. */
export const coloursOf = (kind: Kind) =>
  Object.fromEntries(
    Object.entries(LIGHT as Colours).map(([name, shades]) => [
      name,
      typeof shades === "string"
        ? `rgb(var(--${kind}-${name}) / <alpha-value>)`
        : Object.fromEntries(
            Object.keys(shades).map((shade) => [shade, `rgb(var(--${kind}-${name}-${shade}) / <alpha-value>)`]),
          ),
    ]),
  )
