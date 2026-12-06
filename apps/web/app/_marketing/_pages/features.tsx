import Link from "next/link";
import { createTranslate } from "@/components/i18n/translate";
import type { Locale } from "@/components/i18n/locale";
import { buttonClasses } from "@/components/ui/button-variants";
import { Card } from "@/components/ui/card";
import { messages } from "@/messages";
import { Reveal } from "../_components/reveal";

const FEATURES = [
  "pos",
  "kitchen",
  "tables",
  "site",
  "staff",
  "bills",
  "locations",
  "languages",
] as const;

export function FeaturesPage({ locale }: { locale: Locale }) {
  const t = createTranslate(locale, messages[locale]);
  return (
    <>
      <section className="mx-auto flex w-full max-w-4xl flex-col gap-4 px-page py-16 md:px-page-md">
        <h1 className="text-display text-text">{t("marketing.features.page.title")}</h1>
        <p className="max-w-2xl text-body-lg text-text-secondary">
          {t("marketing.features.page.intro")}
        </p>
      </section>
      <section className="mx-auto w-full max-w-7xl px-page pb-16 md:px-page-md lg:px-page-lg">
        <Reveal className="grid gap-6 md:grid-cols-2">
          {FEATURES.map((id) => (
            <Card key={id} className="flex flex-col gap-2">
              <h2 className="text-h3 text-text">{t(`marketing.features.${id}.title`)}</h2>
              <p className="text-body text-text-secondary">
                {t(`marketing.features.${id}.description`)}
              </p>
            </Card>
          ))}
        </Reveal>
      </section>
      <section className="mx-auto flex w-full max-w-3xl justify-center px-page pb-20 md:px-page-md">
        <Link href="/signup" className={buttonClasses({ variant: "primary", size: "lg" })}>
          {t("marketing.cta.signup")}
        </Link>
      </section>
    </>
  );
}
