import type { Config } from "tailwindcss";

/**
 * KAVACH visual system.
 *
 * Dark navy foundations, one restrained accent, and a severity ramp that is the only
 * place saturated colour is allowed. Risk state must be readable at a glance from
 * across a room during a demo, so severity colours never compete with decoration.
 */
const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        base: "#060911",       // page
        surface: "#0B1020",    // cards
        raised: "#111830",     // rows, inputs
        line: "#1C2542",       // borders
        "line-soft": "#151D35",
        ink: "#E8EDF8",
        muted: "#8C9AB6",
        faint: "#5C6884",
        accent: "#3D7BFF",     // Razorpay-inspired blue, not Razorpay's mark
        "accent-dim": "#1E3A8A",
        allow: "#22C55E",
        review: "#F0A72B",
        hold: "#38BDF8",
        block: "#F04A5A",
        verified: "#A78BFA",
      },
      fontFamily: {
        sans: ['"Inter"', "ui-sans-serif", "system-ui", "-apple-system",
               '"Segoe UI"', "Roboto", "Helvetica Neue", "Arial", "sans-serif"],
        mono: ['"JetBrains Mono"', "ui-monospace", "SFMono-Regular", "Menlo",
               "Consolas", "monospace"],
      },
      spacing: { "8.5": "2.125rem" },
      fontSize: {
        "2xs": ["0.6875rem", { lineHeight: "1rem" }],
      },
      boxShadow: {
        panel: "0 1px 0 0 rgba(255,255,255,0.03) inset, 0 8px 24px -12px rgba(0,0,0,0.8)",
        pop: "0 12px 40px -12px rgba(0,0,0,0.85)",
      },
      keyframes: {
        "fade-up": { from: { opacity: "0", transform: "translateY(4px)" },
                     to: { opacity: "1", transform: "translateY(0)" } },
        "slide-in": { from: { transform: "translateX(100%)" },
                      to: { transform: "translateX(0)" } },
        "pulse-ring": { "0%,100%": { opacity: "0.35" }, "50%": { opacity: "1" } },
      },
      animation: {
        "fade-up": "fade-up 160ms ease-out",
        "slide-in": "slide-in 200ms cubic-bezier(0.32,0.72,0,1)",
        "pulse-ring": "pulse-ring 2.4s ease-in-out infinite",
      },
    },
  },
  plugins: [],
};
export default config;
