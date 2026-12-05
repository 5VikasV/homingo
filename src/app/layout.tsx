import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";

const manrope = localFont({
  src: "../../public/fonts/Manrope.ttf",
  variable: "--font-manrope",
  display: "swap",
  weight: "200 800",
});

export const metadata: Metadata = {
  title: "Nightshift — Make the fix prove itself.",
  description:
    "Discover failures hiding inside seemingly successful fixes. Challenge repairs with seeded execution, inspect state transitions, and keep reproducible regression tests.",
  applicationName: "NIGHTSHIFT",
  openGraph: {
    title: "Nightshift — Make the fix prove itself.",
    description:
      "A repair is a claim. Recovery is evidence. Find the hidden failure and keep the test.",
    type: "website",
  },
  robots: { index: true, follow: true },
};
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#f5f9ff",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={manrope.variable}>
      <body>{children}</body>
    </html>
  );
}
