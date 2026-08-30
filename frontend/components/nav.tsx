"use client";

import { Menu, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import * as React from "react";

import { useApi, type Health } from "@/lib/api";
import { cn } from "@/components/ui";

const LINKS = [
  { href: "/", label: "Overview" },
  { href: "/batch", label: "Batch scoring" },
  { href: "/ring", label: "Abuse rings" },
  { href: "/verify", label: "Verify queue" },
  { href: "/audit", label: "Audit trail" },
  { href: "/metrics", label: "Metrics" },
];

export function Nav() {
  const path = usePathname();
  const { data: health } = useApi<Health>("/health");
  const [open, setOpen] = React.useState(false);

  React.useEffect(() => setOpen(false), [path]);

  const isActive = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-base">
      <div className="shell flex h-16 items-center gap-8">
        <Link href="/" className="flex shrink-0 items-baseline gap-2">
          <span className="text-[22px] font-bold leading-none tracking-tight text-ink">
            Kavach
          </span>
          <span className="hidden text-[13px] font-normal leading-none text-muted sm:inline">
            Risk
          </span>
        </Link>

        <nav className="hidden flex-1 items-center gap-1 lg:flex">
          {LINKS.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className={cn(
                "rounded-pill px-3 py-2 text-[16px] font-medium leading-5 transition-colors",
                isActive(l.href)
                  ? "bg-soft text-ink"
                  : "text-ink hover:bg-soft"
              )}
            >
              {l.label}
            </Link>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-3">
          <ApiDot health={health} />
          <span className="hidden rounded-pill bg-ink px-4 py-2.5 text-[14px] font-medium leading-4 text-white md:inline-block">
            {health?.money_adapter.razorpay_enabled ? "Razorpay test mode" : "Test mode"}
          </span>
          <button
            onClick={() => setOpen((v) => !v)}
            aria-label={open ? "Close menu" : "Open menu"}
            className="flex h-10 w-10 items-center justify-center rounded-pill bg-soft text-ink lg:hidden"
          >
            {open ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>
      </div>

      {open ? (
        <nav className="border-t border-line bg-base lg:hidden">
          <div className="shell flex flex-col py-2">
            {LINKS.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                className={cn(
                  "border-b border-line py-4 text-[18px] font-medium leading-6 last:border-0",
                  isActive(l.href) ? "text-ink" : "text-muted"
                )}
              >
                {l.label}
              </Link>
            ))}
          </div>
        </nav>
      ) : null}
    </header>
  );
}

/** API reachability, stated as plainly as possible. */
function ApiDot({ health }: { health: Health | null }) {
  return (
    <span
      title={
        health
          ? `${health.orders_in_db} orders · ${health.audit_records} audit records`
          : "Start the API: uvicorn backend.app:app --port 8000"
      }
      className="hidden items-center gap-2 text-[14px] leading-5 text-muted sm:inline-flex"
    >
      <span className={cn("h-2 w-2 rounded-pill", health ? "bg-allow" : "bg-block")} />
      {health ? `${health.orders_in_db} orders` : "API offline"}
    </span>
  );
}
