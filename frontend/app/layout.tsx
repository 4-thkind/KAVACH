import type { Metadata } from "next";
import "./globals.css";
import { Nav } from "@/components/nav";

export const metadata: Metadata = {
  title: "KAVACH — AI Risk Manager",
  description:
    "Explainable, defense-only risk controls for Indian D2C merchants: abuse-ring " +
    "detection, return-risk scoring, bounded verification and chargeback evidence.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div className="page-ground flex min-h-screen">
          <Nav />
          <main className="min-w-0 flex-1">{children}</main>
        </div>
      </body>
    </html>
  );
}
