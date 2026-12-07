import { Suspense } from "react";
import { connection } from "next/server";
import { getLocale } from "@/components/i18n/server";
import { createTranslate } from "@/components/i18n/translate";
import type { Locale } from "@/components/i18n/locale";
import { BannerView } from "./banner-view";
import { getPublicSettings } from "@/lib/actions/platform/settings/read";
import { messages } from "@/messages";

/**
 * The platform's maintenance banner for one language (a marketing page has a fixed language). Reads
 * the cached public settings: a change in `/admin` refreshes them. Nothing renders while it is off.
 */
export async function MaintenanceBanner({ locale }: { locale: Locale }) {
  const { maintenanceBanner } = await getPublicSettings();
  if (!maintenanceBanner) return null;
  const message = maintenanceBanner.message[locale];
  // A banner with no text in this language says nothing: skip it rather than show an empty bar.
  if (!message) return null;
  return (
    <BannerView
      level={maintenanceBanner.level}
      message={message}
      t={createTranslate(locale, messages[locale])}
    />
  );
}

async function ForVisitor() {
  return <MaintenanceBanner locale={await getLocale()} />;
}

/** For the pages whose language comes from the visitor's cookie. Reads it inside its own boundary. */
export function VisitorMaintenanceBanner() {
  return (
    <Suspense fallback={null}>
      <ForVisitor />
    </Suspense>
  );
}

/**
 * The settings are read when a visitor asks, never while the site is built: `connection()` keeps this
 * out of the build-time prerender, so the build needs no database and the page around it stays static.
 */
async function AtRequest({ locale }: { locale: Locale }) {
  await connection();
  return <MaintenanceBanner locale={locale} />;
}

/** For the pages with a fixed language. The page shell is static; only this boundary waits for the request. */
export function FixedMaintenanceBanner({ locale }: { locale: Locale }) {
  return (
    <Suspense fallback={null}>
      <AtRequest locale={locale} />
    </Suspense>
  );
}
