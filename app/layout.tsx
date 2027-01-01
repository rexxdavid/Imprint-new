import type { Metadata, Viewport } from "next";
import "./demo-fonts.css";
import "./globals.css";
import "./journey-tabs.css";

export const metadata: Metadata = {
  title: "IMPRINT — Your Brand Studio",
  applicationName: "IMPRINT",
  description: "Start with Ava and build your brand, from the first idea to your logo, colours, typography and brand kit.",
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
