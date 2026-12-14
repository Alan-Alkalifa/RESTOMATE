import Link from "next/link";
import { Suspense } from "react";
import { createTranslate, type Translate } from "@/components/i18n/translate";
import type { Locale } from "@/components/i18n/locale";
import { buttonClasses } from "@/components/ui/button-variants";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton, SkeletonText } from "@/components/ui/skeleton";
import { getPublicPackages } from "@/lib/actions/public/packages";
import type { PublicPackage } from "@/lib/actions/public/types";
import { formatMoney } from "@/lib/money";
import { messages } from "@/messages";
import { PricingRetry } from "../_components/pricing-retry";

const FEATURES = [
  "onlinePayments",
  "reservations",
  "customers",
  "customRoles",
  "staffSchedules",
  "advancedReports",
  "csvExport",
  "themeCustomization",
  "customDomain",
  "loyalty",
] as const;
const LIMITS = ["locations", "staff", "tables"] as const;

/** Every amount is the package's own data. IDR is shown as `Rp 25.000`; another currency as its code and the number. */
function money(amount: number, currency: string): string {
  return currency === "IDR" ? formatMoney(amount) : `${currency} ${amount}`;
}

function limit(t: Translate, value: number | null): string {
  return value === null ? t("marketing.pricing.unlimited") : String(value);
}

function price(t: Translate, amount: number, currency: string, key: "monthly" | "yearly") {
  return amount === 0
    ? t("marketing.pricing.free")
    : t(`marketing.pricing.${key}`, { price: money(amount, currency) });
}

function trial(t: Translate, days: number): string {
  return days > 0 ? t("marketing.pricing.trial", { count: days }) : t("marketing.pricing.no_trial");
}

function Mark({ on, t }: { on: boolean; t: Translate }) {
  return (
    <>
      <span aria-hidden="true" className={on ? "text-success-700" : "text-text-muted"}>
        {on ? "✓" : "–"}
      </span>
      <span className="sr-only">
        {on ? t("marketing.pricing.included") : t("marketing.pricing.not_included")}
      </span>
    </>
  );
}

// A plan name comes from a platform admin and may be one long word: it has to break, or the page
// scrolls sideways on a phone (WCAG 1.4.10). Exported for the test that keeps these classes there.
export function Cards({ plans, t }: { plans: PublicPackage[]; t: Translate }) {
  return (
    <ul className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
      {plans.map((plan) => (
        <li key={plan.key} className="flex min-w-0">
          <Card padding="marketing" className="flex w-full min-w-0 flex-col gap-4 wrap-anywhere">
            <h2 className="text-h2 text-text">{plan.name}</h2>
            {plan.description ? (
              <p className="text-body text-text-secondary">{plan.description}</p>
            ) : null}
            <div className="flex flex-col gap-1">
              <p className="text-h3 text-text">
                {price(t, plan.priceMonthly, plan.currency, "monthly")}
              </p>
              <p className="text-body-sm text-text-secondary">
                {price(t, plan.priceYearly, plan.currency, "yearly")}
              </p>
              <p className="text-body-sm text-text-secondary">{trial(t, plan.trialDays)}</p>
            </div>
            <ul className="flex flex-col gap-1 text-body-sm text-text-secondary">
              {LIMITS.map((id) => (
                <li key={id}>
                  {t(`marketing.pricing.limit.${id}`)}: {limit(t, plan.limits[id])}
                </li>
              ))}
            </ul>
            <Link
              href="/signup"
              // A button is one line of fixed height by default; this one holds the plan's name.
              className={buttonClasses({
                variant: "primary",
                size: "lg",
                className: "mt-auto h-auto! min-h-control-lg py-2 text-center whitespace-normal!",
              })}
            >
              {t("marketing.pricing.cta", { name: plan.name })}
            </Link>
          </Card>
        </li>
      ))}
    </ul>
  );
}

export function Comparison({ plans, t }: { plans: PublicPackage[]; t: Translate }) {
  const rows: { id: string; label: string; cell: (plan: PublicPackage) => React.ReactNode }[] = [
    {
      id: "monthly",
      label: t("marketing.pricing.price.monthly"),
      cell: (p) =>
        p.priceMonthly === 0 ? t("marketing.pricing.free") : money(p.priceMonthly, p.currency),
    },
    {
      id: "yearly",
      label: t("marketing.pricing.price.yearly"),
      cell: (p) =>
        p.priceYearly === 0 ? t("marketing.pricing.free") : money(p.priceYearly, p.currency),
    },
    { id: "trial", label: t("marketing.pricing.trial.row"), cell: (p) => trial(t, p.trialDays) },
    ...LIMITS.map((id) => ({
      id,
      label: t(`marketing.pricing.limit.${id}`),
      cell: (p: PublicPackage) => limit(t, p.limits[id]),
    })),
    ...FEATURES.map((id) => ({
      id,
      label: t(`marketing.pricing.feature.${id}`),
      cell: (p: PublicPackage) => <Mark on={p.features[id]} t={t} />,
    })),
  ];
  return (
    <section aria-labelledby="compare-title" className="mt-16">
      <h2 id="compare-title" className="mb-4 text-h2 text-text">
        {t("marketing.pricing.compare")}
      </h2>
      {/* The table is wider than a phone, so it scrolls sideways in its own region. The region is named
          by the heading and takes focus, so a keyboard user can scroll it with the arrow keys. It is
          `relative` so the screen-reader-only labels in the cells (`absolute`) are placed against it and
          scroll with it, instead of sticking out past the window's edge. */}
      <div
        role="region"
        aria-labelledby="compare-title"
        tabIndex={0}
        className="relative overflow-x-auto rounded-lg border border-border bg-surface"
      >
        <table className="w-full min-w-[40rem] border-collapse text-left text-body-sm">
          <thead>
            <tr className="border-b border-border">
              <th scope="col" className="p-3 text-text-secondary">
                {t("marketing.pricing.compare.feature")}
              </th>
              {plans.map((plan) => (
                <th key={plan.key} scope="col" className="p-3 text-text wrap-anywhere">
                  {plan.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-b border-border last:border-b-0">
                <th scope="row" className="p-3 font-medium text-text">
                  {row.label}
                </th>
                {plans.map((plan) => (
                  <td key={plan.key} className="p-3 text-text-secondary">
                    {row.cell(plan)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

async function Plans({ locale }: { locale: Locale }) {
  const t = createTranslate(locale, messages[locale]);
  const plans = await getPublicPackages();
  if (plans === null) return <PricingRetry />;
  if (plans.length === 0) {
    return (
      <EmptyState
        title={t("marketing.pricing.empty.title")}
        description={t("marketing.pricing.empty.description")}
        action={
          <Link href="/signup" className={buttonClasses({ variant: "primary" })}>
            {t("marketing.cta.signup")}
          </Link>
        }
      />
    );
  }
  return (
    <>
      <Cards plans={plans} t={t} />
      <Comparison plans={plans} t={t} />
    </>
  );
}

function PlansLoading({ label }: { label: string }) {
  return (
    <div role="status" aria-busy="true" className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
      <span className="sr-only">{label}</span>
      {[0, 1, 2].map((i) => (
        <Card key={i} padding="marketing" className="flex flex-col gap-4">
          <Skeleton className="h-7 w-1/2" />
          <SkeletonText lines={2} />
          <Skeleton className="h-10 w-full" />
        </Card>
      ))}
    </div>
  );
}

export function PricingPage({ locale }: { locale: Locale }) {
  const t = createTranslate(locale, messages[locale]);
  return (
    <div className="mx-auto w-full max-w-7xl px-page py-16 md:px-page-md lg:px-page-lg">
      <div className="mb-10 flex max-w-2xl flex-col gap-4">
        <h1 className="text-display text-text">{t("marketing.pricing.page.title")}</h1>
        <p className="text-body-lg text-text-secondary">{t("marketing.pricing.page.intro")}</p>
      </div>
      <Suspense fallback={<PlansLoading label={t("marketing.pricing.loading")} />}>
        <Plans locale={locale} />
      </Suspense>
    </div>
  );
}
