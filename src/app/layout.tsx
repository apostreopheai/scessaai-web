import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL("https://scessa.vercel.app"),
  title: "Scessa",
  applicationName: "Scessa",
  description:
    "Scessa is an AI workspace for conversations, research, and creative work.",
  openGraph: {
    title: "Scessa",
    description:
      "An AI workspace for conversations, research, and creative work.",
    siteName: "Scessa",
    type: "website",
    url: "https://scessa.vercel.app",
  },
  twitter: {
    card: "summary",
    title: "Scessa",
    description:
      "An AI workspace for conversations, research, and creative work.",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}