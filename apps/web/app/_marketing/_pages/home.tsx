import Link from "next/link";
import { createTranslate } from "@/components/i18n/translate";
import type { Locale } from "@/components/i18n/locale";
import { buttonClasses } from "@/components/ui/button-variants";
import { Card } from "@/components/ui/card";
import { messages } from "@/messages";
import { Reveal } from "../_components/reveal";
import { pathFor } from "../_lib/paths";

const FEATURES = ["pos", "kitchen", "tables", "site", "staff", "bills"] as const;
const STEPS = ["one", "two", "three"] as const;

export function HomePage({ locale }: { locale: Locale }) {
  const t = createTranslate(locale, messages[locale]);
  return (
    <>
      {/* The first screen is plain server-rendered HTML: nothing waits for a script. */}
      <section className="mx-auto flex w-full max-w-4xl flex-col items-center gap-6 px-page py-20 text-center md:px-page-md">
        <h1 className="text-display text-text">{t("marketing.hero.title")}</h1>
        <p className="max-w-2xl text-body-lg text-text-secondary">{t("marketing.hero.subtitle")}</p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Link href="/signup" className={buttonClasses({ variant: "spotlight", size: "lg" })}>
            {t("marketing.hero.cta")}
          </Link>
          <Link
            href={pathFor("features", locale)}
            className={buttonClasses({ variant: "outline", size: "lg" })}
          >
            {t("marketing.hero.secondary")}
          </Link>
        </div>
      </section>

      <section
        aria-labelledby="features-title"
        className="mx-auto w-full max-w-7xl px-page pb-20 md:px-page-md lg:px-page-lg"
      >
        <h2 id="features-title" className="mb-6 text-h2 text-text">
          {t("marketing.features.title")}
        </h2>
        <Reveal className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((id) => (
            <Card key={id} className="flex flex-col gap-2">
              <h3 className="text-h3 text-text">{t(`marketing.features.${id}.title`)}</h3>
              <p className="text-body text-text-secondary">
                {t(`marketing.features.${id}.description`)}
              </p>
            </Card>
          ))}
        </Reveal>
      </section>

      <section aria-labelledby="start-title" className="bg-primary-soft py-16">
        <div className="mx-auto w-full max-w-7xl px-page md:px-page-md lg:px-page-lg">
          <h2 id="start-title" className="mb-6 text-h2 text-text">
            {t("marketing.start.title")}
          </h2>
          <ol className="grid gap-6 md:grid-cols-3">
            {STEPS.map((id, index) => (
              <li key={id} className="flex flex-col gap-1">
                <span className="text-h3 text-primary" aria-hidden="true">
                  {index + 1}
                </span>
                <h3 className="text-h3 text-text">{t(`marketing.start.${id}.title`)}</h3>
                <p className="text-body text-text-secondary">
                  {t(`marketing.start.${id}.description`)}
                </p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section
        aria-labelledby="cta-title"
        className="mx-auto flex w-full max-w-3xl flex-col items-center gap-4 px-page py-20 text-center md:px-page-md"
      >
        <h2 id="cta-title" className="text-h2 text-text">
          {t("marketing.cta.title")}
        </h2>
        <p className="text-body-lg text-text-secondary">{t("marketing.cta.description")}</p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Link
            href={pathFor("demo", locale)}
            className={buttonClasses({ variant: "outline", size: "lg" })}
          >
            {t("marketing.cta.demo")}
          </Link>
          <Link href="/signup" className={buttonClasses({ variant: "primary", size: "lg" })}>
            {t("marketing.cta.signup")}
          </Link>
        </div>
      </section>
    </>
  );
}
