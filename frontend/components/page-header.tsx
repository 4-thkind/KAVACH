"use client";

import * as React from "react";

export function PageHeader({ eyebrow, title, lede, right }: {
  eyebrow: string;
  title: string;
  lede: React.ReactNode;
  right?: React.ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-5 border-b border-line px-7 py-6">
      <div className="max-w-3xl">
        <div className="text-[10px] font-semibold uppercase tracking-[0.2em] text-accent">
          {eyebrow}
        </div>
        <h1 className="mt-1.5 text-[22px] font-semibold leading-tight tracking-tight text-ink">
          {title}
        </h1>
        <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted">{lede}</p>
      </div>
      {right ? <div className="flex items-center gap-2">{right}</div> : null}
    </header>
  );
}
