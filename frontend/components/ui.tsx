"use client";

/**
 * KAVACH UI primitives — cva variants + a `cn` merge helper, hand-written rather than
 * generated so the console ships with no runtime UI dependency beyond Tailwind.
 *
 * Shape language: the pill (999px) on every interactive element, 16px on every card,
 * Level 0 flat by default. Ink is the only fill that carries emphasis.
 */
import { cva, type VariantProps } from "class-variance-authority";
import { clsx, type ClassValue } from "clsx";
import { X } from "lucide-react";
import * as React from "react";
import { createPortal } from "react-dom";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// ------------------------------------------------------------------ primitives ----
export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("rounded-xl border border-line bg-surface", className)} {...props} />
  );
}

/** The grey-tinted sub-region card. */
export function CardSoft({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("rounded-xl bg-soft", className)} {...props} />;
}

export function CardHeader({ title, hint, right, className }: {
  title: React.ReactNode; hint?: React.ReactNode; right?: React.ReactNode; className?: string;
}) {
  return (
    <div className={cn("flex items-start justify-between gap-4 border-b border-line px-6 py-5", className)}>
      <div className="min-w-0">
        <h2 className="text-[20px] font-bold leading-7 tracking-tight text-ink">{title}</h2>
        {hint ? <p className="mt-1.5 text-[14px] leading-5 text-muted">{hint}</p> : null}
      </div>
      {right}
    </div>
  );
}

const buttonStyles = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-pill font-medium transition-colors disabled:pointer-events-none disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2",
  {
    variants: {
      variant: {
        // The black pill. One per visible viewport is the whole conversion story.
        default: "bg-ink text-white hover:bg-elevated",
        // The white pill paired with it.
        outline: "border border-line bg-surface text-ink hover:bg-soft",
        // The grey tertiary pill.
        subtle: "bg-soft text-ink hover:bg-line",
        danger: "border border-ink bg-surface text-ink hover:bg-ink hover:text-white",
        success: "border border-allow bg-surface text-allow hover:bg-allow hover:text-white",
      },
      size: {
        sm: "h-8 px-3 text-[14px] leading-4",
        md: "h-10 px-4 text-[16px] leading-5",
        lg: "h-12 px-5 text-[18px] leading-6",
      },
    },
    defaultVariants: { variant: "default", size: "md" },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonStyles> {}

export function Button({ className, variant, size, ...props }: ButtonProps) {
  return <button className={cn(buttonStyles({ variant, size }), className)} {...props} />;
}

export function Input({ className, ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        "h-12 w-full rounded-md border border-transparent bg-soft px-4 text-[16px] leading-6 text-ink placeholder:text-faint focus:border-ink focus:outline-none",
        className
      )}
      {...props}
    />
  );
}

export function Select({ className, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn(
        "h-12 rounded-md border border-transparent bg-soft px-3 text-[16px] leading-6 text-ink focus:border-ink focus:outline-none",
        className
      )}
      {...props}
    />
  );
}

// ------------------------------------------------------------------ risk states ---
/**
 * Decision chrome is grayscale; the severity hue rides on a 6px dot only. `block` is
 * the exception — it gets the ink fill, because a polarity flip is the loudest thing
 * this system can say and blocking is the loudest thing it does.
 */
export const DECISION_META: Record<
  string,
  { label: string; cls: string; dot: string; blurb: string }
> = {
  allow: {
    label: "Allow", cls: "border-line bg-surface text-ink", dot: "bg-allow",
    blurb: "Cleared. Money action permitted, order goes straight to dispatch.",
  },
  review: {
    label: "Review", cls: "border-transparent bg-soft text-ink", dot: "bg-review",
    blurb: "Queued for a human. Nothing ships and nothing is refused until someone looks.",
  },
  hold_for_verification: {
    label: "Hold", cls: "border-transparent bg-soft text-ink", dot: "bg-hold",
    blurb: "Held pending OTP verification. Released automatically once the customer confirms.",
  },
  block: {
    label: "Block", cls: "border-transparent bg-ink text-white", dot: "bg-white",
    blurb: "Money action prevented. No order is created with the payment provider.",
  },
  verified: {
    label: "Verified", cls: "border-line bg-surface text-ink", dot: "bg-verified",
    blurb: "Customer verified by OTP. Hold released.",
  },
  released: {
    label: "Released", cls: "border-line bg-surface text-ink", dot: "bg-allow",
    blurb: "Hold lifted, order back in the dispatch queue.",
  },
};

export function DecisionBadge({ decision, size = "md", className }: {
  decision: string; size?: "sm" | "md"; className?: string;
}) {
  const m = DECISION_META[decision] ?? {
    label: decision.replace(/_/g, " "),
    cls: "border-line bg-surface text-muted", dot: "bg-faint", blurb: "",
  };
  return (
    <span
      title={m.blurb}
      className={cn(
        "inline-flex items-center gap-2 rounded-pill border font-medium",
        size === "sm" ? "px-2.5 py-1 text-[13px] leading-4" : "px-3 py-1.5 text-[14px] leading-4",
        m.cls, className
      )}
    >
      <span className={cn("h-1.5 w-1.5 rounded-pill", m.dot)} />
      {m.label}
    </span>
  );
}

const SEVERITY_DOT: Record<string, string> = {
  critical: "bg-block", high: "bg-review", medium: "bg-hold", low: "bg-faint",
};

export function SignalChip({ signal }: { signal: { label: string; value: string; severity: string } }) {
  return (
    <span className="inline-flex items-center gap-2 rounded-pill bg-soft px-3 py-1.5 text-[14px] leading-4 text-ink">
      <span className={cn("h-1.5 w-1.5 rounded-pill", SEVERITY_DOT[signal.severity] ?? SEVERITY_DOT.low)} />
      <span className="font-medium">{signal.label}</span>
      <span className="font-mono text-[13px] text-muted">{signal.value}</span>
    </span>
  );
}

/** Risk score as a compact bar + number. The bar is the thing you read at a glance. */
export function RiskMeter({ value, width = 56 }: { value: number; width?: number }) {
  const pct = Math.max(0, Math.min(1, value ?? 0));
  const color = pct >= 0.7 ? "bg-ink" : pct >= 0.44 ? "bg-review" : pct >= 0.28 ? "bg-hold" : "bg-allow";
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 overflow-hidden rounded-pill bg-line" style={{ width }}>
        <div className={cn("h-full rounded-pill", color)} style={{ width: `${pct * 100}%` }} />
      </div>
      <span className="w-9 font-mono text-[13px] tabular-nums text-ink">{pct.toFixed(2)}</span>
    </div>
  );
}

/**
 * Hover explanation. Portaled to <body> and positioned in fixed coordinates so it
 * escapes table cards' `overflow-hidden` and never runs off the right edge of the
 * viewport — both of which clipped it when it lived inline inside the trigger.
 */
export function Why({ reasons, label = "Why?" }: { reasons: string[]; label?: string }) {
  const triggerRef = React.useRef<HTMLSpanElement>(null);
  const [pos, setPos] = React.useState<{ top: number; left: number } | null>(null);
  const panelWidth = 420;

  const open = () => {
    const r = triggerRef.current?.getBoundingClientRect();
    if (!r) return;
    const left = Math.min(r.left, window.innerWidth - panelWidth - 16);
    setPos({ top: r.bottom + 8, left: Math.max(16, left) });
  };
  const close = () => setPos(null);

  if (!reasons?.length) return null;
  return (
    <>
      <span
        ref={triggerRef}
        onMouseEnter={open}
        onMouseLeave={close}
        className="cursor-help rounded-pill bg-soft px-2.5 py-1 text-[13px] leading-4 font-medium text-ink hover:bg-line"
      >
        {label}
      </span>
      {pos
        ? createPortal(
            <div
              style={{ top: pos.top, left: pos.left, width: `min(${panelWidth}px, 90vw)` }}
              className="pointer-events-none fixed z-50 rounded-xl border border-line bg-surface p-5 text-left shadow-pop"
            >
              <span className="mb-3 block text-[12px] font-medium uppercase leading-5 tracking-[0.08em] text-muted">
                Contributing reasons
              </span>
              <ul className="space-y-2">
                {reasons.map((r, i) => (
                  <li key={i} className="flex gap-3 text-[14px] leading-5 text-ink">
                    <span className="mt-2 h-1 w-1 shrink-0 rounded-pill bg-ink" />
                    <span>{r}</span>
                  </li>
                ))}
              </ul>
            </div>,
            document.body
          )
        : null}
    </>
  );
}

/**
 * A headline number. Large display figure, label above, supporting line below —
 * the tone prop tints only the label dot, never the figure.
 */
export function Stat({ label, value, sub, tone = "default", hint }: {
  label: string; value: React.ReactNode; sub?: React.ReactNode;
  tone?: "default" | "good" | "warn" | "bad" | "accent"; hint?: string;
}) {
  const dot = {
    default: "bg-faint", good: "bg-allow", warn: "bg-review",
    bad: "bg-ink", accent: "bg-hold",
  };
  return (
    <Card className="p-6" title={hint}>
      <div className="flex items-center gap-2">
        <span className={cn("h-1.5 w-1.5 rounded-pill", dot[tone])} />
        <span className="text-[14px] font-medium leading-4 text-muted">{label}</span>
      </div>
      <div className="mt-4 text-[32px] font-bold leading-10 tracking-tight tabular-nums text-ink">
        {value}
      </div>
      {sub ? <div className="mt-3 text-[14px] leading-5 text-muted">{sub}</div> : null}
    </Card>
  );
}

export function Drawer({ open, onClose, title, subtitle, children, width = 620 }: {
  open: boolean; onClose: () => void; title: React.ReactNode;
  subtitle?: React.ReactNode; children: React.ReactNode; width?: number;
}) {
  React.useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    if (open) window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <aside
        className="relative flex h-full animate-slide-in flex-col bg-surface shadow-pop"
        style={{ width: `min(${width}px, 96vw)` }}
      >
        <header className="flex items-start justify-between gap-4 border-b border-line px-6 py-5">
          <div className="min-w-0">
            <h3 className="truncate text-[24px] font-bold leading-8 tracking-tight text-ink">{title}</h3>
            {subtitle ? <p className="mt-1 text-[14px] leading-5 text-muted">{subtitle}</p> : null}
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-pill bg-soft text-ink hover:bg-line"
          >
            <X size={18} />
          </button>
        </header>
        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
      </aside>
    </div>
  );
}

export function Section({ title, children, className }: {
  title: string; children: React.ReactNode; className?: string;
}) {
  return (
    <section className={cn("mb-8", className)}>
      <h4 className="mb-3 text-[12px] font-medium uppercase leading-5 tracking-[0.08em] text-muted">
        {title}
      </h4>
      {children}
    </section>
  );
}

export function KV({ k, v, mono = false }: { k: string; v: React.ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-line py-3 last:border-0">
      <span className="shrink-0 text-[14px] leading-5 text-muted">{k}</span>
      <span className={cn("min-w-0 truncate text-right text-[14px] leading-5 text-ink", mono && "font-mono tabular-nums")}>
        {v}
      </span>
    </div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-[180px] items-center justify-center rounded-xl bg-soft px-8 py-12 text-center text-[16px] leading-6 text-muted">
      {children}
    </div>
  );
}

export function Spinner({ label = "Loading" }: { label?: string }) {
  return (
    <div className="flex items-center gap-3 px-1 py-10 text-[16px] leading-6 text-muted">
      <span className="h-4 w-4 animate-spin rounded-pill border-2 border-line border-t-ink" />
      {label}…
    </div>
  );
}

export function ErrorBox({ message }: { message: string }) {
  return (
    <div className="rounded-xl bg-ink p-6 text-white">
      <p className="text-[24px] font-bold leading-8 tracking-tight">Could not reach the Kavach API</p>
      <p className="mt-3 font-mono text-[13px] leading-5 text-[#afafaf]">{message}</p>
      <p className="mt-4 max-w-2xl text-[16px] leading-6 text-[#efefef]">
        Start it with{" "}
        <code className="rounded bg-[#282828] px-2 py-1 font-mono text-[14px]">
          uvicorn backend.app:app --port 8000
        </code>{" "}
        and seed with{" "}
        <code className="rounded bg-[#282828] px-2 py-1 font-mono text-[14px]">
          python scripts/seed_db.py
        </code>
        .
      </p>
    </div>
  );
}

export function TestModeBadge({ mode }: { mode?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[13px] font-medium uppercase leading-4 tracking-[0.06em] text-faint">
      <span className="h-1.5 w-1.5 rounded-pill bg-hold" />
      {mode ?? "Test mode"}
    </span>
  );
}

export function StatusChip({ status, reviewer }: { status: string; reviewer?: string | null }) {
  const map: Record<string, string> = {
    detected: "bg-soft text-muted",
    confirmed_abuse: "bg-ink text-white",
    dismissed_fp: "border border-line bg-surface text-ink",
  };
  const label: Record<string, string> = {
    detected: "Unreviewed",
    confirmed_abuse: "Confirmed abuse",
    dismissed_fp: "Dismissed as FP",
  };
  return (
    <span
      title={reviewer ? `Reviewed by ${reviewer}` : "No human verdict yet"}
      className={cn("rounded-pill px-2.5 py-1 text-[13px] font-medium leading-4",
                    map[status] ?? map.detected)}
    >
      {label[status] ?? status}
    </span>
  );
}

// ------------------------------------------------------------------ charts -------
/** Single source of truth for chart ink, so the recharts props stay in the system. */
export const CHART = {
  ink: "#000000",
  body: "#5e5e5e",
  mute: "#afafaf",
  grid: "#e2e2e2",
  soft: "#efefef",
  allow: "#0b6b3f",
  review: "#8a5a00",
  hold: "#1f4f8f",
  block: "#000000",
  verified: "#5b3d8f",
  cursor: "#00000008",
} as const;

export const TOOLTIP_STYLE = {
  background: "#ffffff",
  border: "1px solid #e2e2e2",
  borderRadius: 12,
  boxShadow: "rgba(0,0,0,0.16) 0px 4px 16px 0px",
  fontSize: 13,
  color: "#000000",
} as const;

// ------------------------------------------------------------------ formatting ---
export const inr = (n: number | null | undefined) =>
  n == null ? "—" : `₹${Math.round(n).toLocaleString("en-IN")}`;

export const inr2 = (n: number | null | undefined) =>
  n == null ? "—" : `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

export const pct = (n: number | null | undefined, d = 1) =>
  n == null ? "—" : `${(n * 100).toFixed(d)}%`;

export const ts = (s: string | null | undefined) => {
  if (!s) return "—";
  const d = new Date(s.includes("T") || s.includes("Z") ? s : s.replace(" ", "T") + "Z");
  if (Number.isNaN(d.getTime())) return s;
  return d.toLocaleString("en-IN", {
    day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false,
  });
};
