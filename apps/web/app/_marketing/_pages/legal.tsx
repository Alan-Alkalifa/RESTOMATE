import { createTranslate } from "@/components/i18n/translate";
import type { Locale } from "@/components/i18n/locale";
import { messages } from "@/messages";
import { LEGAL_DRAFT, PRIVACY_SECTIONS, TERMS_SECTIONS } from "../_lib/legal";
import type { LegalPage as LegalDoc } from "../_lib/paths";

/** Terms or Privacy in one language. While `LEGAL_DRAFT` is true, a notice says the text is a draft. */
export function LegalPage({ locale, doc }: { locale: Locale; doc: LegalDoc }) {
  const t = createTranslate(locale, messages[locale]);
  const sections = doc === "terms" ? TERMS_SECTIONS : PRIVACY_SECTIONS;
  return (
    <article className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-page py-16 md:px-page-md">
      <header className="flex flex-col gap-4">
        <h1 className="text-display text-text">{t(`legal.${doc}.title`)}</h1>
        {LEGAL_DRAFT ? (
          <p
            role="note"
            className="rounded-md border border-border bg-warning-50 p-3 text-body-sm text-text"
          >
            <strong>{t("legal.draft.title")}.</strong> {t("legal.draft.notice")}
          </p>
        ) : null}
        <p className="text-body-lg text-text-secondary">{t(`legal.${doc}.intro`)}</p>
      </header>
      {sections.map((id) => (
        <section key={id} aria-labelledby={`${doc}-${id}`} className="flex flex-col gap-2">
          <h2 id={`${doc}-${id}`} className="text-h3 text-text">
            {t(`legal.${doc}.${id}.title`)}
          </h2>
          <p className="max-w-prose text-body text-text-secondary">
            {t(`legal.${doc}.${id}.body`)}
          </p>
        </section>
      ))}
    </article>
  );
}
