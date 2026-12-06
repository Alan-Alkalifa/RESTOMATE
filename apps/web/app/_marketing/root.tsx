import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Plus_Jakarta_Sans } from "next/font/google";
import { I18nProvider } from "@/components/i18n/provider";
import type { Locale } from "@/components/i18n/locale";
import { MotionProvider } from "@/components/motion/provider";
import { FixedMaintenanceBanner } from "@/components/shell/maintenance-banner";
import { messages } from "@/messages";
import "../globals.css";
import { SmoothScroll } from "./_components/smooth-scroll";
import { siteOrigin } from "./_lib/seo";

// Self-hosted at build time by next/font. `--font-sans` in globals.css reads this variable.
const jakarta = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  display: "swap",
});

/**
 * The root of the public site in one language. The two languages are two root layouts
 * (`(marketing-en)` and `(marketing-id)`), so `<html lang>` is in the first response and the page is
 * static: nothing reads a cookie or a header. The brand name is the same in both languages.
 */
export function MarketingRoot({ locale, children }: { locale: Locale; children: ReactNode }) {
  return (
    <html lang={locale} className={`${jakarta.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">
        <MotionProvider>
          <I18nProvider locale={locale} messages={messages[locale]}>
            <SmoothScroll />
            <FixedMaintenanceBanner locale={locale} />
            {children}
          </I18nProvider>
        </MotionProvider>
      </body>
    </html>
  );
}

/** Title template and metadata base for the public site. */
export function marketingRootMetadata(): Metadata {
  const origin = siteOrigin();
  return {
    metadataBase: origin ? new URL(origin) : undefined,
    title: {
      default: messages.en["meta.title"],
      template: `%s · ${messages.en["auth.screen.brand"]}`,
    },
  };
}
