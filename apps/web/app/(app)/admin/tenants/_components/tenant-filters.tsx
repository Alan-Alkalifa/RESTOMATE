import Link from "next/link";
import type { Translate } from "@/components/i18n/translate";
import { buttonClasses } from "@/components/ui/button-variants";
import { Field, Input, Select } from "@/components/ui/field";
import { TENANT_SEARCH_MAX } from "@/lib/actions/platform/tenants/schemas";

export type TenantQuery = { search: string; packageKey: string; status: string; page: string };

/**
 * Search and filters as a plain GET form: the address holds the state, so a filtered list can be
 * shared, reloaded or opened with Back, and it works before any script has loaded.
 */
export function TenantFilters({
  query,
  plans,
  t,
}: {
  query: TenantQuery;
  plans: { key: string; name: string }[];
  t: Translate;
}) {
  const active = query.search !== "" || query.packageKey !== "" || query.status !== "";
  return (
    <form
      method="get"
      role="search"
      aria-label={t("platform.tenants.filter.label")}
      className="flex flex-col gap-3 md:flex-row md:items-end"
    >
      <Field label={t("platform.tenants.filter.search")} className="md:flex-1">
        <Input
          name="search"
          type="search"
          defaultValue={query.search}
          maxLength={TENANT_SEARCH_MAX}
          autoComplete="off"
        />
      </Field>
      <Field label={t("platform.tenants.filter.plan")}>
        <Select name="packageKey" defaultValue={query.packageKey}>
          <option value="">{t("platform.tenants.filter.all_plans")}</option>
          {plans.map((plan) => (
            <option key={plan.key} value={plan.key}>
              {plan.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t("platform.tenants.filter.status")}>
        <Select name="status" defaultValue={query.status}>
          <option value="">{t("platform.tenants.filter.all_statuses")}</option>
          <option value="active">{t("platform.tenants.status.active")}</option>
          <option value="suspended">{t("platform.tenants.status.suspended")}</option>
        </Select>
      </Field>
      <div className="flex gap-2">
        <button type="submit" className={buttonClasses({ variant: "primary" })}>
          {t("platform.tenants.filter.apply")}
        </button>
        {active ? (
          <Link href="/admin/tenants" className={buttonClasses({ variant: "ghost" })}>
            {t("platform.tenants.filter.reset")}
          </Link>
        ) : null}
      </div>
    </form>
  );
}
