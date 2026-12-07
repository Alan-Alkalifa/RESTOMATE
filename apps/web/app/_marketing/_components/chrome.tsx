"use client";

import Link from "next/link";
import { useI18n } from "@/components/i18n/provider";
import { buttonClasses } from "@/components/ui/button";
import { pathFor, type MarketingPage } from "../_lib/paths";
import { MarketingLanguageSwitch } from "./language-switch";

const NAV: MarketingPage[] = ["home", "features", "pricing", "demo"];

export function MarketingHeader({ page }: { page: MarketingPage }) {
  const { t, locale } = useI18n();
  return (
    <header className="border-b border-border bg-surface">
      <div className="mx-auto flex min-h-16 w-full max-w-7xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-page py-2 md:px-page-md lg:px-page-lg">
        <Link href={pathFor("home", locale)} className="text-h3 text-primary">
          {t("auth.screen.brand")}
        </Link>
        <nav aria-label={t("marketing.nav.label")} className="flex flex-wrap items-center gap-1">
          {NAV.map((item) => (
            <Link
              key={item}
              href={pathFor(item, locale)}
              aria-current={item === page ? "page" : undefined}
              className={buttonClasses({
                variant: item === page ? "soft" : "ghost",
              })}
            >
              {t(`marketing.nav.${item}`)}
            </Link>
          ))}
        </nav>
        {/* Wraps on a narrow phone: the picker, Log in and Get started are 375 px wide in one row. */}
        <div className="flex max-w-full flex-wrap items-center gap-x-3 gap-y-2">
          <MarketingLanguageSwitch page={page} />
          <Link href="/login" className={buttonClasses({ variant: "ghost" })}>
            {t("marketing.nav.login")}
          </Link>
          <Link href="/signup" className={buttonClasses({ variant: "primary" })}>
            {t("marketing.nav.signup")}
          </Link>
        </div>
      </div>
    </header>
  );
}

export function MarketingFooter({ year }: { year: number }) {
  const { t, locale } = useI18n();
  return (
    <footer className="border-t border-border bg-surface">
      <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-2 px-page py-6 text-body-sm text-text-secondary md:px-page-md lg:px-page-lg">
        <span>{t("marketing.footer.copy", { year })}</span>
        <nav aria-label={t("marketing.footer.legal")} className="flex gap-4">
          {(["terms", "privacy"] as const).map((item) => (
            <Link
              key={item}
              href={pathFor(item, locale)}
              className="underline-offset-2 hover:underline"
            >
              {t(`marketing.footer.${item}`)}
            </Link>
          ))}
        </nav>
        <span>{t("marketing.footer.tagline")}</span>
      </div>
    </footer>
  );
}
