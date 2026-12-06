import Link from "next/link";
import { createTranslate } from "@/components/i18n/translate";
import type { Locale } from "@/components/i18n/locale";
import { buttonClasses } from "@/components/ui/button-variants";
import { Card } from "@/components/ui/card";
import { getDemoStorefrontUrl } from "@/lib/actions/public/demo";
import { messages } from "@/messages";

export function DemoPage({ locale }: { locale: Locale }) {
  const t = createTranslate(locale, messages[locale]);
  // Another host than the app's in general, so a plain link; `null` when the URLs are not set.
  const demoUrl = getDemoStorefrontUrl();
  return (
    <section className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-page py-16 md:px-page-md">
      <h1 className="text-display text-text">{t("marketing.demo.page.title")}</h1>
      <p className="text-body-lg text-text-secondary">{t("marketing.demo.page.intro")}</p>
      <Card className="flex flex-col items-start gap-3">
        {demoUrl ? (
          <>
            <a href={demoUrl} className={buttonClasses({ variant: "primary", size: "lg" })}>
              {t("marketing.demo.open")}
            </a>
            <p className="text-body-sm text-text-secondary">{t("marketing.demo.note")}</p>
          </>
        ) : (
          <p role="status" className="text-body text-text-secondary">
            {t("marketing.demo.unavailable")}
          </p>
        )}
      </Card>
      <div className="flex flex-col items-start gap-3">
        <p className="text-body text-text">{t("marketing.demo.signup")}</p>
        <Link href="/signup" className={buttonClasses({ variant: "outline", size: "md" })}>
          {t("marketing.cta.signup")}
        </Link>
      </div>
    </section>
  );
}
