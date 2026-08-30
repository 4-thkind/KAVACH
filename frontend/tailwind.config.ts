import type { Config } from "tailwindcss";

/**
 * KAVACH visual system.
 *
 * A black-and-white duet. Ink is the only conversion colour — every primary action,
 * every emphatic state, the footer. Everything else is canvas white and four greys.
 * The pill (999px) is the interactive signature; cards sit at 16px.
 *
 * The one deliberate departure: decision state keeps a muted severity hue, carried on a
 * 6px dot rather than a filled badge. This is a risk console — an operator has to read
 * allow/review/hold/block across a room — so the ramp survives, desaturated to print
 * weights so it never competes with the ink/canvas structure.
 */
const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        base: "#ffffff",         // page canvas
        surface: "#ffffff",      // cards
        raised: "#f3f3f3",       // rows, inputs (canvas-softer)
        soft: "#efefef",         // chips, subtle pills (canvas-soft)
        line: "#e2e2e2",         // borders (surface-pressed)
        ink: "#000000",
        muted: "#5e5e5e",        // body
        faint: "#afafaf",        // mute — placeholders, fine print
        mid: "#4b4b4b",          // hairline-mid — muted links
        elevated: "#282828",     // near-black hover on dark controls
        accent: "#000000",       // the brand has no second accent; ink is the accent
        "accent-dim": "#282828",
        link: "#0000ee",

        // Severity ramp — print weights, dots only. Never a page-level accent.
        allow: "#0b6b3f",
        review: "#8a5a00",
        hold: "#1f4f8f",
        block: "#000000",
        verified: "#5b3d8f",
      },
      fontFamily: {
        sans: ["var(--font-inter)", "ui-sans-serif", "system-ui", "-apple-system",
               '"Segoe UI"', "Roboto", "Helvetica Neue", "Arial", "sans-serif"],
        mono: ['"JetBrains Mono"', "ui-monospace", "SFMono-Regular", "Menlo",
               "Consolas", "monospace"],
      },
      spacing: { "8.5": "2.125rem" },
      borderRadius: {
        md: "8px",
        lg: "12px",
        xl: "16px",
        pill: "999px",
        tab: "36px",
      },
      fontSize: {
        "2xs": ["0.6875rem", { lineHeight: "1rem" }],
        // Display scale — weight 700, sentence case, tight leading, never letter-spaced.
        "display-sm": ["20px", { lineHeight: "28px", fontWeight: "700" }],
        "display-md": ["24px", { lineHeight: "32px", fontWeight: "700" }],
        "display-lg": ["32px", { lineHeight: "40px", fontWeight: "700" }],
        "display-xl": ["36px", { lineHeight: "44px", fontWeight: "700" }],
        "display-xxl": ["52px", { lineHeight: "64px", fontWeight: "700" }],
      },
      boxShadow: {
        // Level 0 flat is the default. Shadow is reserved for floating pills and
        // the two surfaces that genuinely overlay content.
        panel: "none",
        card: "rgba(0,0,0,0.12) 0px 4px 16px 0px",
        pop: "rgba(0,0,0,0.16) 0px 4px 16px 0px",
        pill: "rgba(0,0,0,0.16) 0px 2px 8px 0px",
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
