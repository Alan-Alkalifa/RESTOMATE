import "./globals.css";
import { Plus_Jakarta_Sans } from "next/font/google";
import type { Metadata } from "next";

const jakarta = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  display: "swap",
});

export const metadata: Metadata = { title: "404" };

/**
 * The 404 for an address that matches no route. The app has several root layouts and no top-level
 * one, so Next.js renders this file alone (it needs its own `<html>`). Plain on purpose: a visitor
 * here has no language or session to read. Routes that exist keep their own `not-found.tsx`.
 */
export default function GlobalNotFound() {
  return (
    <html lang="en" className={`${jakarta.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col items-center justify-center gap-2 bg-dominant-50 p-6 text-center">
        <h1 className="text-h2 text-text">404</h1>
        <p className="text-body text-text-secondary">This page could not be found.</p>
      </body>
    </html>
  );
}
