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
  plugins: [plugin(({ addBase }) => addBase(THEMES))],
};
export default config;
