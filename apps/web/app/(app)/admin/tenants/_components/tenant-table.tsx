import Link from "next/link";
import type { Locale } from "@/components/i18n/locale";
import { formatDate } from "@/components/i18n/format";
import type { Translate } from "@/components/i18n/translate";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import type { TenantListItem } from "@/lib/actions/platform/tenants/schemas";
import { SubscriptionBadge, TenantStatusBadge } from "./tenant-status-badge";

/** Dates on the platform side use one zone, not each restaurant's. */
export const PLATFORM_TIMEZONE = "Asia/Jakarta";

export function TenantTable({
  tenants,
  locale,
  t,
}: {
  tenants: TenantListItem[];
  locale: Locale;
  t: Translate;
}) {
  return (
    <Table caption={t("platform.tenants.table.caption")}>
      <THead>
        <TR>
          <TH>{t("platform.tenants.col.name")}</TH>
          <TH>{t("platform.tenants.col.status")}</TH>
          <TH>{t("platform.tenants.col.plan")}</TH>
          <TH numeric>{t("platform.tenants.col.locations")}</TH>
          <TH>{t("platform.tenants.col.signed_up")}</TH>
          <TH>{t("platform.tenants.col.last_activity")}</TH>
        </TR>
      </THead>
      <TBody>
        {tenants.map((tenant) => (
          <TR key={tenant.orgId}>
            <TD label={t("platform.tenants.col.name")}>
              <Link
                href={`/admin/tenants/${tenant.orgId}`}
                className="font-semibold text-secondary-700 underline-offset-2 hover:underline"
              >
                {tenant.name}
              </Link>
              <span className="block text-body-sm text-text-secondary">{tenant.slug}</span>
            </TD>
            <TD label={t("platform.tenants.col.status")}>
              <TenantStatusBadge status={tenant.status} t={t} />
            </TD>
            <TD label={t("platform.tenants.col.plan")}>
              {tenant.plan ? (
                <span className="flex flex-col items-start gap-1">
                  <span>{tenant.plan.name}</span>
                  <SubscriptionBadge status={tenant.plan.subscriptionStatus} t={t} />
                </span>
              ) : (
                <span className="text-text-secondary">{t("platform.tenants.no_plan")}</span>
              )}
            </TD>
            <TD numeric label={t("platform.tenants.col.locations")}>
              {tenant.locationCount}
            </TD>
            <TD label={t("platform.tenants.col.signed_up")}>
              {formatDate(tenant.signedUpAt, locale, PLATFORM_TIMEZONE, "date")}
            </TD>
            <TD label={t("platform.tenants.col.last_activity")}>
              {tenant.lastActivityAt ? (
                formatDate(tenant.lastActivityAt, locale, PLATFORM_TIMEZONE, "dateTime")
              ) : (
                <span className="text-text-secondary">{t("platform.tenants.no_activity")}</span>
              )}
            </TD>
          </TR>
        ))}
      </TBody>
    </Table>
  );
}
