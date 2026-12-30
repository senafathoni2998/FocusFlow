import type { Config } from "tailwindcss";
import plugin from "tailwindcss/plugin";
import { coloursOf, LIGHT, THEMES } from "./palette";

const { white: _, ...colors } = LIGHT;
const { white: __, ...text } = coloursOf("text"); // on a button it stays white
const line = coloursOf("line");

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors,
      backgroundColor: coloursOf("bg"),
      textColor: text,
      placeholderColor: text,
      ringColor: text,
      borderColor: { ...line, DEFAULT: "rgb(var(--line-gray-200))" },
    },
  },
  plugins: [
    plugin(({ addBase, addVariant }) => {
      addBase(THEMES)
      // Where the lists have room beside the tasks. An open task takes it on a laptop: the page
      // makes way for it from 1280 pixels on (layout.tsx).
      addVariant("beside", [
        "@media (min-width: 1024px) and (max-width: 1279.98px)",
        "@media (min-width: 1280px) { :where(html:not([data-panel])) & }",
        "@media (min-width: 1536px)",
      ])
    }),
  ],
};
export default config;
