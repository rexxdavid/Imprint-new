import type { Metadata, Viewport } from "next";
import "./demo-fonts.css";
import "./globals.css";
import "./journey-tabs.css";

export const metadata: Metadata = {
  title: "IMPRINT · Brand discovery",
  description: "A short conversation about your brand, with Ava from Imprint.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
