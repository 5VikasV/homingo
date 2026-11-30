import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "NIGHTSHIFT — Recovery, with receipts.",
  description:
    "Break a working service. Watch an on-call investigation. Make the repair prove itself. An interactive AI reliability lab.",
  applicationName: "NIGHTSHIFT",
  openGraph: {
    title: "NIGHTSHIFT — Recovery, with receipts.",
    description: "An AI on-call engineer that has to prove the fix.",
    type: "website",
  },
  robots: { index: true, follow: true },
};
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#f8f9fb",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
