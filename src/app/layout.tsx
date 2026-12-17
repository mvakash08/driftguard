import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "DriftGuard — AP agent that remembers",
  description:
    "Autonomous Accounts Payable anomaly & vendor-creep agent for Indian SMBs, powered by Hindsight memory (retain, recall, reflect).",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="antialiased font-sans">{children}</body>
    </html>
  );
}
