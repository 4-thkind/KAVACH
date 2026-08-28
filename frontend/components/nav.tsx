"use client";

import {
  Activity, FileSearch, GitBranch, LayoutDashboard, ShieldCheck, Table2,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { useApi, type Health } from "@/lib/api";
import { cn } from "@/components/ui";

const LINKS = [
  { href: "/", label: "Overview", icon: LayoutDashboard, hint: "Risk posture" },
  { href: "/batch", label: "Batch Scoring", icon: Table2, hint: "Score & act" },
  { href: "/ring", label: "Abuse Rings", icon: GitBranch, hint: "Graph detection" },
  { href: "/verify", label: "Verify Queue", icon: ShieldCheck, hint: "OTP hold/release" },
  { href: "/audit", label: "Audit Trail", icon: FileSearch, hint: "Every decision" },
  { href: "/metrics", label: "Honest Metrics", icon: Activity, hint: "Held-out truth" },
];

export function Nav() {
  const path = usePathname();
  const { data: health } = useApi<Health>("/health");

  return (
    <nav className="sticky top-0 flex h-screen w-[228px] shrink-0 flex-col border-r border-line bg-surface/70">
      <Link href="/" className="flex items-center gap-2.5 border-b border-line px-5 py-4">
        <Shield />
        <div className="leading-tight">
          <div className="text-[15px] font-bold tracking-[0.18em] text-ink">KAVACH</div>
          <div className="text-[9.5px] uppercase tracking-[0.14em] text-faint">
            AI Risk Manager
          </div>
        </div>
      </Link>

      <div className="flex-1 space-y-0.5 p-2.5">
        {LINKS.map((l) => {
          const active = l.href === "/" ? path === "/" : path.startsWith(l.href);
          const Icon = l.icon;
          return (
            <Link
              key={l.href}
              href={l.href}
              className={cn(
                "group flex items-center gap-2.5 rounded-lg px-3 py-2 transition-colors",
                active
                  ? "bg-accent/12 text-ink ring-1 ring-inset ring-accent/25"
                  : "text-muted hover:bg-raised hover:text-ink"
              )}
            >
              <Icon size={15} className={active ? "text-accent" : "text-faint group-hover:text-muted"} />
              <span className="flex-1">
                <span className="block text-[12.5px] font-medium">{l.label}</span>
                <span className="block text-[10px] text-faint">{l.hint}</span>
              </span>
            </Link>
          );
        })}
      </div>

      <div className="space-y-2 border-t border-line p-3.5">
        <div className="rounded-lg border border-line-soft bg-raised/60 p-2.5">
          <div className="flex items-center gap-1.5">
            <span
              className={cn(
                "h-1.5 w-1.5 rounded-full",
                health ? "bg-allow" : "bg-block"
              )}
            />
            <span className="text-[10.5px] font-medium text-ink">
              {health ? "API connected" : "API offline"}
            </span>
          </div>
          {health ? (
            <p className="mt-1 text-[10px] leading-relaxed text-faint">
              {health.orders_in_db} orders · {health.audit_records} audit records
            </p>
          ) : (
            <p className="mt-1 text-[10px] text-faint">start uvicorn on :8000</p>
          )}
        </div>

        <div className="rounded-lg border border-review/25 bg-review/[0.06] p-2.5">
          <div className="text-[9.5px] font-semibold uppercase tracking-widest text-review">
            {health?.money_adapter.razorpay_enabled ? "Razorpay Test Mode" : "Test Mode"}
          </div>
          <p className="mt-1 text-[10px] leading-relaxed text-muted">
            {health?.money_adapter.razorpay_enabled
              ? `Gated on ${health.money_adapter.key_id_masked} — test orders only`
              : health?.money_adapter.fallback_reason
              ? `Mock adapter: ${health.money_adapter.fallback_reason}`
              : "Internal mock money adapter — no real money, no keys required."}
          </p>
        </div>

        <p className="px-1 text-[9.5px] leading-relaxed text-faint">
          Defense-only. Detects and verifies abuse; never enables it.
        </p>
      </div>
    </nav>
  );
}

function Shield() {
  return (
    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M12 2.5 4.5 5.6v6.2c0 4.6 3.2 8.6 7.5 9.7 4.3-1.1 7.5-5.1 7.5-9.7V5.6L12 2.5Z"
        stroke="#3D7BFF" strokeWidth="1.4" strokeLinejoin="round" fill="#3D7BFF14"
      />
      <path d="M8.6 12.1l2.4 2.4 4.4-4.9" stroke="#3D7BFF" strokeWidth="1.6"
            strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
