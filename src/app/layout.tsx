import type { Metadata, Viewport } from "next";
import DiceButton from "@/components/dice/DiceButton";
import "./globals.css";

export const metadata: Metadata = { title: "DnD Solo" };

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="id">
      <body className="min-h-screen bg-zinc-950 text-zinc-100">
        {children}
        <DiceButton />
      </body>
    </html>
  );
}
