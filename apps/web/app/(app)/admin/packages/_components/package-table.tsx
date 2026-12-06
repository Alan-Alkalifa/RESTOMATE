import Link from "next/link";
import type { Translate } from "@/components/i18n/translate";
import { Badge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button-variants";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import type { AdminPackage } from "@/lib/actions/platform/packages/schemas";
import { ArchiveButton } from "./archive-dialog";
import { formatPrice } from "./format";
import { MakeDefaultButton } from "./make-default-button";

export function PackageTable({ packages, t }: { packages: AdminPackage[]; t: Translate }) {
  const limit = (value: number | null) =>
    value === null ? t("platform.packages.unlimited") : value;
  return (
    <Table caption={t("platform.packages.table.caption")}>
      <THead>
        <TR>
          <TH>{t("platform.packages.col.name")}</TH>
          <TH>{t("platform.packages.col.state")}</TH>
          <TH numeric>{t("platform.packages.col.price")}</TH>
          <TH>{t("platform.packages.col.trial")}</TH>
          <TH>{t("platform.packages.col.limits")}</TH>
          <TH>{t("platform.packages.col.actions")}</TH>
        </TR>
      </THead>
      <TBody>
        {packages.map((p) => (
          <TR key={p.id}>
            <TD label={t("platform.packages.col.name")}>
              <Link
                href={`/admin/packages/${p.id}`}
                className="font-semibold text-secondary-700 underline-offset-2 hover:underline"
              >
                {p.name}
              </Link>
              <span className="block text-body-sm text-text-secondary">{p.key}</span>
            </TD>
            <TD label={t("platform.packages.col.state")}>
              <span className="flex flex-wrap gap-1">
                <Badge tone={p.isActive ? "success" : "neutral"}>
                  {t(
                    p.isActive
                      ? "platform.packages.state.active"
                      : "platform.packages.state.archived",
                  )}
                </Badge>
                {p.isDefault ? (
                  <Badge tone="info">{t("platform.packages.badge.default")}</Badge>
                ) : null}
                {p.isPublic ? (
                  <Badge tone="neutral-muted">{t("platform.packages.badge.public")}</Badge>
                ) : null}
              </span>
            </TD>
            <TD numeric label={t("platform.packages.col.price")}>
              {formatPrice(p.priceMonthly, p.currency)}
            </TD>
            <TD label={t("platform.packages.col.trial")}>
              {t("platform.packages.trial_days", { count: p.trialDays })}
            </TD>
            <TD label={t("platform.packages.col.limits")}>
              {t("platform.packages.limits", {
                locations: limit(p.maxLocations),
                staff: limit(p.maxStaff),
                tables: limit(p.maxTables),
              })}
            </TD>
            <TD label={t("platform.packages.col.actions")}>
              <span className="flex flex-wrap items-center gap-2">
                <Link
                  href={`/admin/packages/${p.id}`}
                  className={buttonClasses({ variant: "outline", size: "sm" })}
                >
                  {t("platform.packages.edit")}
                </Link>
                {p.isActive && !p.isDefault ? <MakeDefaultButton packageId={p.id} /> : null}
                {p.isActive ? (
                  <ArchiveButton packageId={p.id} name={p.name} isDefault={p.isDefault} />
                ) : null}
              </span>
            </TD>
          </TR>
        ))}
      </TBody>
    </Table>
  );
}
