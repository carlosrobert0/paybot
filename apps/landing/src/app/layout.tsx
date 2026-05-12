import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "PayBot — DAO payroll via Telegram on Solana",
  description:
    "Squads multisig, but you approve from your phone. Self-custody. Built for the Solana Frontier Hackathon 2026.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
