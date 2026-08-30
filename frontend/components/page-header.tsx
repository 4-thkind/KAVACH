"use client";

import * as React from "react";

/**
 * Sentence-case display headline, lead paragraph, optional action cluster.
 * The eyebrow is small caps grey — the one place uppercase is allowed.
 */
export function PageHeader({ eyebrow, title, lede, right }: {
  eyebrow: string;
  title: string;
  lede: React.ReactNode;
  right?: React.ReactNode;
}) {
  return (
    <header className="border-b border-line">
      <div className="shell flex flex-wrap items-end justify-between gap-8 py-12">
        <div className="max-w-2xl">
          <p className="text-[12px] font-medium uppercase leading-5 tracking-[0.08em] text-muted">
            {eyebrow}
          </p>
          <h1 className="mt-3 text-[36px] font-bold leading-[44px] tracking-tight text-ink">
            {title}
          </h1>
          <p className="mt-4 text-[18px] font-normal leading-6 text-muted">{lede}</p>
        </div>
        {right ? <div className="flex items-center gap-3">{right}</div> : null}
      </div>
    </header>
  );
}
