import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { formatDate } from "@/components/i18n/format";
import { getTranslate } from "@/components/i18n/server";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { getTenant } from "@/lib/actions/platform/tenants/actions";
import { LoadError } from "../_components/load-error";
import { PLATFORM_TIMEZONE } from "../_components/tenant-table";
import { SubscriptionBadge, TenantStatusBadge } from "../_components/tenant-status-badge";
import { OwnerReset } from "./_components/owner-reset";
import { StatusAction } from "./_components/status-action";
import { UsageMeter } from "./_components/usage-meter";

/** One restaurant: status, usage against limits, plan history, owners and recent activity. */
async function Detail({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  const [{ locale, t }, result] = await Promise.all([getTranslate(), getTenant({ orgId })]);
  if (!result.ok) {
    if (result.error.code === "not_found" || result.error.code === "validation") notFound();
    return <LoadError titleKey="platform.tenant.error.title" />;
  }
  const { tenant, usage, subscriptions, owners, audit } = result.data;
  const day = (value: string) => formatDate(value, locale, PLATFORM_TIMEZONE, "date");
  const time = (value: string) => formatDate(value, locale, PLATFORM_TIMEZONE, "dateTime");

  return (
    <div className="flex flex-col gap-6">
      <Link
        href="/admin/tenants"
        className="self-start text-body-sm text-secondary-700 underline-offset-2 hover:underline"
      >
        {t("platform.tenant.back")}
      </Link>

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-2">
          <h1 className="text-h1 text-text">{tenant.name}</h1>
          <TenantStatusBadge status={tenant.status} t={t} />
        </div>
        <StatusAction orgId={tenant.orgId} name={tenant.name} status={tenant.status} />
      </header>

      <Card>
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            [t("platform.tenant.address"), tenant.slug],
            [t("platform.tenant.currency"), tenant.currency],
            [t("platform.tenant.timezone"), tenant.timezone],
            [t("platform.tenant.signed_up"), day(tenant.signedUpAt)],
          ].map(([label, value]) => (
            <div key={label} className="flex flex-col gap-1">
              <dt className="text-body-sm text-text-secondary">{label}</dt>
              <dd className="break-words text-body text-text">{value}</dd>
            </div>
          ))}
        </dl>
      </Card>

      <Card as="section" aria-labelledby="usage-title" className="flex flex-col gap-4">
        <h2 id="usage-title" className="text-h3 text-text">
          {t("platform.tenant.usage.title")}
        </h2>
        {subscriptions.every((s) => s.status === "canceled") ? (
          <p className="text-body-sm text-text-secondary">{t("platform.tenant.usage.no_plan")}</p>
        ) : null}
        <UsageMeter label={t("platform.tenant.usage.locations")} usage={usage.locations} t={t} />
        <UsageMeter label={t("platform.tenant.usage.staff")} usage={usage.staff} t={t} />
        <UsageMeter label={t("platform.tenant.usage.tables")} usage={usage.tables} t={t} />
      </Card>

      <section aria-labelledby="subs-title" className="flex flex-col gap-3">
        <h2 id="subs-title" className="text-h3 text-text">
          {t("platform.tenant.subs.title")}
        </h2>
        {subscriptions.length === 0 ? (
          <p className="text-body text-text-secondary">{t("platform.tenant.subs.empty")}</p>
        ) : (
          <Table caption={t("platform.tenant.subs.caption")}>
            <THead>
              <TR>
                <TH>{t("platform.tenant.subs.col.plan")}</TH>
                <TH>{t("platform.tenant.subs.col.status")}</TH>
                <TH>{t("platform.tenant.subs.col.trial_ends")}</TH>
                <TH>{t("platform.tenant.subs.col.period")}</TH>
                <TH>{t("platform.tenant.subs.col.canceled")}</TH>
              </TR>
            </THead>
            <TBody>
              {subscriptions.map((sub) => (
                <TR key={sub.id}>
                  <TD label={t("platform.tenant.subs.col.plan")}>{sub.packageName}</TD>
                  <TD label={t("platform.tenant.subs.col.status")}>
                    <SubscriptionBadge status={sub.status} t={t} />
                  </TD>
                  <TD label={t("platform.tenant.subs.col.trial_ends")}>
                    {sub.trialEndsAt ? day(sub.trialEndsAt) : "–"}
                  </TD>
                  <TD label={t("platform.tenant.subs.col.period")}>
                    {day(sub.currentPeriodStart)} –{" "}
                    {sub.currentPeriodEnd
                      ? day(sub.currentPeriodEnd)
                      : t("platform.tenant.subs.open_ended")}
                  </TD>
                  <TD label={t("platform.tenant.subs.col.canceled")}>
                    {sub.canceledAt ? day(sub.canceledAt) : "–"}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </section>

      <section aria-labelledby="owners-title" className="flex flex-col gap-3">
        <h2 id="owners-title" className="text-h3 text-text">
          {t("platform.tenant.owners.title")}
        </h2>
        {owners.length === 0 ? (
          <p className="text-body text-text-secondary">{t("platform.tenant.owners.empty")}</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {owners.map((owner) => (
              <li key={owner.userId}>
                <Card className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex min-w-0 flex-col">
                    <span className="text-body font-medium text-text">
                      {owner.fullName ?? t("platform.tenant.owners.unnamed")}
                    </span>
                    <span className="break-all text-body-sm text-text-secondary">
                      {owner.email ?? t("platform.tenant.owners.no_email")}
                    </span>
                  </div>
                  {owner.email ? <OwnerReset orgId={tenant.orgId} userId={owner.userId} /> : null}
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="audit-title" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="audit-title" className="text-h3 text-text">
            {t("platform.tenant.audit.title")}
          </h2>
          <p className="text-body-sm text-text-secondary">{t("platform.tenant.audit.latest")}</p>
        </div>
        {audit.length === 0 ? (
          <p className="text-body text-text-secondary">{t("platform.tenant.audit.empty")}</p>
        ) : (
          <ol className="flex flex-col divide-y divide-border rounded-lg border border-border bg-surface">
            {audit.map((entry) => (
              <li key={entry.id} className="flex flex-col gap-1 px-4 py-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  {/* An action name is shown as it is, also when it is a new one. */}
                  <span className="font-mono text-body-sm text-text">{entry.action}</span>
                  <time dateTime={entry.createdAt} className="text-body-sm text-text-secondary">
                    {time(entry.createdAt)}
                  </time>
                </div>
                {entry.reason ? (
                  <p className="text-body-sm text-text-secondary">
                    <span className="font-medium text-text">
                      {t("platform.tenant.audit.reason")}:{" "}
                    </span>
                    {entry.reason}
                  </p>
                ) : null}
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}

function DetailLoading() {
  return (
    <div role="status" aria-busy="true" className="flex flex-col gap-4">
      <Skeleton className="h-9 w-1/2" />
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-40 w-full" />
    </div>
  );
}

export default function TenantPage({ params }: { params: Promise<{ orgId: string }> }) {
  return (
    <Suspense fallback={<DetailLoading />}>
      <Detail params={params} />
    </Suspense>
  );
}
