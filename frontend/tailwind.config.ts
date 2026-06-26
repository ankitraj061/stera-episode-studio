import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        canvas: "#0a0a0f",
        surface: "#13131a",
        "surface-raised": "#1b1b25",
        border: "#27272f",
        accent: {
          DEFAULT: "#7c5cff",
          dim: "#5b3fd6",
          glow: "#a78bfa",
        },
      },
      backgroundImage: {
        "grid-glow":
          "radial-gradient(circle at 20% -10%, rgba(124,92,255,0.25), transparent 40%), radial-gradient(circle at 100% 0%, rgba(56,189,248,0.18), transparent 35%)",
      },
      fontFamily: {
        sans: ["var(--font-sans)", "system-ui", "sans-serif"],
      },
      animation: {
        "pulse-slow": "pulse 2.5s cubic-bezier(0.4, 0, 0.6, 1) infinite",
      },
    },
  },
  plugins: [],
};

export default config;
