"use client";

/**
 * KAVACH UI primitives — shadcn/ui patterns (cva variants + a `cn` merge helper),
 * hand-written rather than pulled in via the generator so the console ships with no
 * runtime UI dependency beyond Tailwind. Same API shape, same class conventions.
 */
import { cva, type VariantProps } from "class-variance-authority";
import { clsx, type ClassValue } from "clsx";
import { X } from "lucide-react";
import * as React from "react";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// ------------------------------------------------------------------ primitives ----
export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "rounded-xl border border-line bg-surface shadow-panel",
        className
      )}
      {...props}
    />
  );
}

export function CardHeader({ title, hint, right, className }: {
  title: React.ReactNode; hint?: React.ReactNode; right?: React.ReactNode; className?: string;
}) {
  return (
    <div className={cn("flex items-start justify-between gap-4 border-b border-line-soft px-5 py-3.5", className)}>
      <div className="min-w-0">
        <h2 className="text-[13px] font-semibold tracking-wide text-ink">{title}</h2>
        {hint ? <p className="mt-0.5 text-2xs text-faint">{hint}</p> : null}
      </div>
      {right}
    </div>
  );
}

const buttonStyles = cva(
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg text-[12.5px] font-medium transition-colors disabled:pointer-events-none disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60",
  {
    variants: {
      variant: {
        default: "bg-accent text-white hover:bg-accent/90",
        outline: "border border-line bg-raised text-ink hover:border-accent/60 hover:bg-raised/70",
        ghost: "text-muted hover:bg-raised hover:text-ink",
        danger: "border border-block/40 bg-block/10 text-block hover:bg-block/20",
        success: "border border-allow/40 bg-allow/10 text-allow hover:bg-allow/20",
      },
      size: { sm: "h-7 px-2.5", md: "h-8.5 px-3.5 py-2", lg: "h-10 px-5 text-[13.5px]" },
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
        "h-8.5 w-full rounded-lg border border-line bg-raised px-3 text-[12.5px] text-ink placeholder:text-faint focus:border-accent/70 focus:outline-none focus:ring-1 focus:ring-accent/40",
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
        "h-8.5 rounded-lg border border-line bg-raised px-2.5 text-[12.5px] text-ink focus:border-accent/70 focus:outline-none",
        className
      )}
      {...props}
    />
  );
}

// ------------------------------------------------------------------ risk states ---
export const DECISION_META: Record<
  string,
  { label: string; cls: string; dot: string; blurb: string }
> = {
  allow: {
    label: "ALLOW", cls: "border-allow/35 bg-allow/10 text-allow", dot: "bg-allow",
    blurb: "Cleared. Money action permitted, order goes straight to dispatch.",
  },
  review: {
    label: "REVIEW", cls: "border-review/35 bg-review/10 text-review", dot: "bg-review",
    blurb: "Queued for a human. Nothing ships and nothing is refused until someone looks.",
  },
  hold_for_verification: {
    label: "HOLD", cls: "border-hold/35 bg-hold/10 text-hold", dot: "bg-hold",
    blurb: "Held pending OTP verification. Released automatically once the customer confirms.",
  },
  block: {
    label: "BLOCK", cls: "border-block/35 bg-block/10 text-block", dot: "bg-block",
    blurb: "Money action prevented. No order is created with the payment provider.",
  },
  verified: {
    label: "VERIFIED", cls: "border-verified/35 bg-verified/10 text-verified", dot: "bg-verified",
    blurb: "Customer verified by OTP. Hold released.",
  },
  released: {
    label: "RELEASED", cls: "border-allow/35 bg-allow/10 text-allow", dot: "bg-allow",
    blurb: "Hold lifted, order back in the dispatch queue.",
  },
};

export function DecisionBadge({ decision, size = "md", className }: {
  decision: string; size?: "sm" | "md"; className?: string;
}) {
  const m = DECISION_META[decision] ?? {
    label: decision.replace(/_/g, " ").toUpperCase(),
    cls: "border-line bg-raised text-muted", dot: "bg-faint", blurb: "",
  };
  return (
    <span
      title={m.blurb}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border font-semibold tracking-wider",
        size === "sm" ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-1 text-[10.5px]",
        m.cls, className
      )}
    >
      <span className={cn("h-1.5 w-1.5 rounded-full", m.dot)} />
      {m.label}
    </span>
  );
}

const SEVERITY_CLS: Record<string, string> = {
  critical: "border-block/40 bg-block/10 text-block",
  high: "border-review/40 bg-review/10 text-review",
  medium: "border-hold/35 bg-hold/10 text-hold",
  low: "border-line bg-raised text-muted",
};

export function SignalChip({ signal }: { signal: { label: string; value: string; severity: string } }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px]",
        SEVERITY_CLS[signal.severity] ?? SEVERITY_CLS.low
      )}
    >
      <span className="font-medium">{signal.label}</span>
      <span className="font-mono text-[10.5px] opacity-70">{signal.value}</span>
    </span>
  );
}

/** Risk score as a compact bar + number. The bar is the thing you read at a glance. */
export function RiskMeter({ value, width = 56 }: { value: number; width?: number }) {
  const pct = Math.max(0, Math.min(1, value ?? 0));
  const color = pct >= 0.7 ? "bg-block" : pct >= 0.44 ? "bg-review" : pct >= 0.28 ? "bg-hold" : "bg-allow";
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 overflow-hidden rounded-full bg-line" style={{ width }}>
        <div className={cn("h-full rounded-full", color)} style={{ width: `${pct * 100}%` }} />
      </div>
      <span className="w-9 font-mono text-[11.5px] tabular-nums text-ink">{pct.toFixed(2)}</span>
    </div>
  );
}

/** Hover explanation. Pure CSS — no popper, no portal, no dependency. */
export function Why({ reasons, label = "Why?" }: { reasons: string[]; label?: string }) {
  if (!reasons?.length) return null;
  return (
    <span className="group relative inline-block">
      <span className="cursor-help rounded border border-line-soft px-1.5 py-0.5 text-[10.5px] text-muted underline decoration-dotted underline-offset-2 hover:border-accent/50 hover:text-accent">
        {label}
      </span>
      <span className="pointer-events-none absolute left-0 top-full z-50 mt-1.5 hidden w-[420px] max-w-[70vw] rounded-lg border border-line bg-surface p-3 text-left shadow-pop group-hover:block">
        <span className="mb-1.5 block text-[10px] font-semibold uppercase tracking-widest text-faint">
          Contributing reasons
        </span>
        <ul className="space-y-1">
          {reasons.map((r, i) => (
            <li key={i} className="flex gap-2 text-[11.5px] leading-snug text-ink">
              <span className="mt-[6px] h-1 w-1 shrink-0 rounded-full bg-accent" />
              <span>{r}</span>
            </li>
          ))}
        </ul>
      </span>
    </span>
  );
}

export function Stat({ label, value, sub, tone = "default", hint }: {
  label: string; value: React.ReactNode; sub?: React.ReactNode;
  tone?: "default" | "good" | "warn" | "bad" | "accent"; hint?: string;
}) {
  const tones = {
    default: "text-ink", good: "text-allow", warn: "text-review",
    bad: "text-block", accent: "text-accent",
  };
  return (
    <Card className="p-4" title={hint}>
      <div className="text-[10.5px] font-medium uppercase tracking-widest text-faint">{label}</div>
      <div className={cn("mt-2 font-mono text-[26px] font-semibold leading-none tabular-nums", tones[tone])}>
        {value}
      </div>
      {sub ? <div className="mt-2 text-[11.5px] leading-snug text-muted">{sub}</div> : null}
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
      <div className="absolute inset-0 bg-black/65 backdrop-blur-[2px]" onClick={onClose} />
      <aside
        className="relative flex h-full animate-slide-in flex-col border-l border-line bg-surface shadow-pop"
        style={{ width: `min(${width}px, 96vw)` }}
      >
        <header className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold text-ink">{title}</h3>
            {subtitle ? <p className="mt-0.5 text-[11.5px] text-muted">{subtitle}</p> : null}
          </div>
          <button onClick={onClose} className="rounded-md p-1 text-faint hover:bg-raised hover:text-ink">
            <X size={16} />
          </button>
        </header>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
      </aside>
    </div>
  );
}

export function Section({ title, children, className }: {
  title: string; children: React.ReactNode; className?: string;
}) {
  return (
    <section className={cn("mb-5", className)}>
      <h4 className="mb-2 text-[10px] font-semibold uppercase tracking-widest text-faint">{title}</h4>
      {children}
    </section>
  );
}

export function KV({ k, v, mono = false }: { k: string; v: React.ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-line-soft py-1.5 last:border-0">
      <span className="shrink-0 text-[11.5px] text-muted">{k}</span>
      <span className={cn("min-w-0 truncate text-right text-[12px] text-ink", mono && "font-mono tabular-nums")}>
        {v}
      </span>
    </div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-[160px] items-center justify-center rounded-lg border border-dashed border-line px-6 py-10 text-center text-[12.5px] text-faint">
      {children}
    </div>
  );
}

export function Spinner({ label = "Loading" }: { label?: string }) {
  return (
    <div className="flex items-center gap-2.5 px-1 py-8 text-[12.5px] text-faint">
      <span className="h-3 w-3 animate-spin rounded-full border-[1.5px] border-line border-t-accent" />
      {label}…
    </div>
  );
}

export function ErrorBox({ message }: { message: string }) {
  return (
    <Card className="border-block/40 bg-block/5 p-4">
      <p className="text-[12.5px] font-medium text-block">Could not reach the KAVACH API</p>
      <p className="mt-1.5 font-mono text-[11px] leading-relaxed text-muted">{message}</p>
      <p className="mt-2.5 text-[11.5px] text-muted">
        Start it with <code className="rounded bg-raised px-1.5 py-0.5 font-mono text-[11px] text-ink">
          uvicorn backend.app:app --port 8000
        </code> and seed with <code className="rounded bg-raised px-1.5 py-0.5 font-mono text-[11px] text-ink">
          python scripts/seed_db.py
        </code>.
      </p>
    </Card>
  );
}

export function TestModeBadge({ mode }: { mode?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-md border border-review/40 bg-review/10 px-2 py-1 text-[10px] font-semibold uppercase tracking-widest text-review">
      <span className="h-1.5 w-1.5 animate-pulse-ring rounded-full bg-review" />
      {mode ?? "Test mode"}
    </span>
  );
}

export function StatusChip({ status, reviewer }: { status: string; reviewer?: string | null }) {
  const map: Record<string, string> = {
    detected: "border-line bg-raised text-muted",
    confirmed_abuse: "border-block/40 bg-block/10 text-block",
    dismissed_fp: "border-allow/40 bg-allow/10 text-allow",
  };
  const label: Record<string, string> = {
    detected: "unreviewed",
    confirmed_abuse: "confirmed abuse",
    dismissed_fp: "dismissed as FP",
  };
  return (
    <span
      title={reviewer ? `Reviewed by ${reviewer}` : "No human verdict yet"}
      className={cn("rounded-md border px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wider",
                    map[status] ?? map.detected)}
    >
      {label[status] ?? status}
    </span>
  );
}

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
