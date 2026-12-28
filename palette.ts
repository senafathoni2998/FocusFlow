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
    50: "#f2f8fc", 100: "#e8f1f7", 200: "#d3e2eb", 300: "#b4cad7", 400: "#86a0b0",
    500: "#567080", 600: "#456072", 700: "#2c4b5f", 800: "#153c54", 900: "#082f49",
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
    gray: { 400: "#4e6878", 500: "#4e6878" },
    primary: { 600: "#0270a8", 700: "#03649a" },
    success: { 600: "#137a39", 700: "#126c34" },
    warning: { 600: "#b45309" },
  },
  line: {},
}

/** What is another colour in the dark, as a background, as text and as a line. */
const DARK: Sets = {
  bg: {
    white: "#0a2836",
    gray: {
      50: "#061b26", 100: "#113546", 200: "#1b475b", 300: "#326079", 400: "#6f8fa1",
      700: "#afc8d6", 800: "#1d4a60", 900: "#1d4a60",
    },
    primary: { 50: "#0c354b", 100: "#0d4260", 200: "#0f4d6c" },
    success: { 50: "#0a2f2c", 100: "#0e3f38", 200: "#14574b" },
    warning: { 50: "#2e2310", 100: "#3f2f10", 200: "#5a4210" },
    danger: { 50: "#331a1d", 100: "#4a2023", 200: "#6b2a2e" },
  },
  text: {
    gray: {
      200: "#1d4a60", 300: "#557a8d", 400: "#97b3c2", 500: "#9cb7c6",
      600: "#afc8d6", 700: "#c6dbe6", 800: "#dcecf5", 900: "#e9f5fc",
    },
    primary: { 600: "#4cc3f9", 700: "#6bcdfa", 800: "#a5e0fd", 900: "#d5f0fe" },
    success: { 600: "#4ade80", 700: "#6ee7a0", 800: "#a7f3c4" },
    warning: { 600: "#fbbf24", 700: "#fcd34d", 800: "#fde68a" },
    danger: { 600: "#f98080", 700: "#fca5a5", 800: "#fecaca" },
  },
  line: {
    white: "#0a2836",
    gray: { 100: "#113546", 200: "#1c4053", 300: "#326079", 400: "#557a8d", 500: "#8facbc" },
    primary: { 200: "#0f4d6c", 600: "#4cc3f9" },
    success: { 200: "#14574b", 600: "#4ade80" },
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
