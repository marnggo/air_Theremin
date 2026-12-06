import type { Metadata } from "next";
import { Instrument_Sans } from "next/font/google";
import "./globals.css";

// next/font self-hosts the files at build time: no request to Google from the player's browser.
const instrumentSans = Instrument_Sans({ variable: "--font-instrument-sans", subsets: ["latin"] });

const description = "Play music with your hands in the air. Hand tracking runs in your browser: your camera never leaves your device.";

export const metadata: Metadata = {
  title: "Air Theremin",
  description,
  openGraph: { title: "Air Theremin", description, type: "website" },
  twitter: { card: "summary_large_image", title: "Air Theremin", description },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${instrumentSans.variable} h-full antialiased`}>
      <body className="h-full overflow-hidden">{children}</body>
    </html>
  );
}
