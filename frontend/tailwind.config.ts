import type { Config } from "tailwindcss";

// MockView design tokens: the Brand Identity Board palette, refined for the app redesign
// (navy sidebar, warm cream surfaces, gold calls to action, blue data marks).
const config: Config = {
  darkMode: ["class"],
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        navy: { DEFAULT: "#0B1F3B", 800: "#0E2442", 700: "#12294A", 600: "#1B3558", 500: "#24456F", 400: "#335A88" },
        slate: { blue: "#376A90" },
        soft: { blue: "#8FB6D9" },
        // Data marks (progress bars, charts, selected states).
        ocean: { DEFAULT: "#3D78B4", 100: "#E2ECF6", 50: "#F1F6FB" },
        sand: { DEFAULT: "#F4C992", dark: "#E8B574", ink: "#86561A", 100: "#FBEBD3", 50: "#FDF6EA" },
        cream: { DEFAULT: "#F8F4EC", 50: "#FFFDF9", 200: "#EFE9DC" },
        // semantic (readability/feedback only)
        success: { DEFAULT: "#27694C", 50: "#E8F3EC" },
        danger: "#B23A27",
        border: "#E6DECF",
      },
      fontFamily: {
        serif: ["'Playfair Display Variable'", "Playfair Display", "serif"],
        sans: ["'Inter Variable'", "Inter", "system-ui", "sans-serif"],
      },
      borderRadius: { card: "16px", control: "10px" },
      boxShadow: {
        card: "0 1px 2px rgba(11,31,59,0.04), 0 6px 20px rgba(11,31,59,0.06)",
        lift: "0 12px 32px rgba(11,31,59,0.14)",
      },
    },
  },
  plugins: [],
};
export default config;
