import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Euaggelion AI Trading Web",
  description:
    "AI-powered trading terminal for Deriv MT5. Strategies, conversational AI trading assistant, risk management and trade monitoring.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen font-sans">{children}</body>
    </html>
  );
}
