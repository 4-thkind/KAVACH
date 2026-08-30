import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { Nav } from "@/components/nav";
import { Footer } from "@/components/footer";

/* One family, two roles: 700 for display, 400/500 for text. Loaded properly rather
   than named-and-hoped-for in a font stack. */
const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "700"],
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  title: "KAVACH — AI Risk Manager",
  description:
    "Explainable, defense-only risk controls for Indian D2C merchants: abuse-ring " +
    "detection, return-risk scoring, bounded verification and chargeback evidence.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={inter.variable}>
      <body className="font-sans">
        <div className="flex min-h-screen flex-col">
          <Nav />
          <main className="min-w-0 flex-1">{children}</main>
          <Footer />
        </div>
      </body>
    </html>
  );
}
