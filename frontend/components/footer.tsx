import Link from "next/link";

/** The black band. The polarity flip is the depth cue — no hairlines, no cards. */
export function Footer() {
  return (
    <footer className="mt-16 bg-ink text-white">
      <div className="shell py-12">
        <p className="text-[32px] font-bold leading-10 tracking-tight">Kavach</p>

        <div className="mt-10 grid gap-10 sm:grid-cols-2 lg:grid-cols-4">
          <FooterCol
            title="Detect"
            links={[
              ["Abuse rings", "/ring"],
              ["Batch scoring", "/batch"],
            ]}
          />
          <FooterCol
            title="Act"
            links={[
              ["Verify queue", "/verify"],
              ["Audit trail", "/audit"],
            ]}
          />
          <FooterCol title="Measure" links={[["Held-out metrics", "/metrics"]]} />
          <div>
            <p className="text-[16px] font-medium leading-5">Defense-only</p>
            <p className="mt-4 max-w-xs text-[14px] leading-5 text-[#afafaf]">
              Kavach detects and verifies abuse; it never enables it. No card testing, no
              identity synthesis, no bypass tooling. Every money action is bounded, gated
              and audit-logged in test mode.
            </p>
          </div>
        </div>

        <div className="mt-12 flex flex-col gap-2 border-t border-[#4b4b4b] pt-8 text-[12px] leading-5 text-[#afafaf] sm:flex-row sm:justify-between">
          <span>All data in this console is synthetic. No real customer data was used.</span>
          <span>Built for the Razorpay AI Buildathon · Track 2</span>
        </div>
      </div>
    </footer>
  );
}

function FooterCol({ title, links }: { title: string; links: [string, string][] }) {
  return (
    <div>
      <p className="text-[16px] font-medium leading-5">{title}</p>
      <ul className="mt-4 space-y-3">
        {links.map(([label, href]) => (
          <li key={href}>
            <Link href={href} className="text-[14px] leading-5 text-[#afafaf] hover:text-white">
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
