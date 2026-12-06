import { Suspense } from "react";
import Link from "next/link";
import { getTranslate } from "@/components/i18n/server";
import { buttonClasses } from "@/components/ui/button-variants";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { listPackages } from "@/lib/actions/platform/packages/actions";
import { listTenants } from "@/lib/actions/platform/tenants/actions";
import { LoadError } from "./_components/load-error";
import { TenantFilters, type TenantQuery } from "./_components/tenant-filters";
import { TenantPagination } from "./_components/tenant-pagination";
import { TenantTable } from "./_components/tenant-table";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const first = (value: string | string[] | undefined): string =>
  (Array.isArray(value) ? value[0] : value) ?? "";

/** The restaurants list. The address holds the search, filters and page. */
async function Tenants({ searchParams }: { searchParams: SearchParams }) {
  const raw = await searchParams;
  const query: TenantQuery = {
    search: first(raw.search),
    packageKey: first(raw.packageKey),
    status: first(raw.status),
    page: first(raw.page),
  };
  const [{ locale, t }, list, packages] = await Promise.all([
    getTranslate(),
    listTenants(query),
    listPackages(),
  ]);
  // The filter shows every plan, archived ones too: a restaurant can still be on one.
  const plans = packages.ok ? packages.data.packages.map(({ key, name }) => ({ key, name })) : [];
  const filtered = query.search !== "" || query.packageKey !== "" || query.status !== "";

  let body;
  if (!list.ok) {
    body =
      list.error.code === "validation" ? (
        <EmptyState
          title={t("platform.tenants.invalid_filter")}
          action={
            <Link href="/admin/tenants" className={buttonClasses({ variant: "primary" })}>
              {t("platform.tenants.filter.reset")}
            </Link>
          }
        />
      ) : (
        <LoadError titleKey="platform.tenants.error.title" />
      );
  } else if (list.data.tenants.length === 0) {
    body = filtered ? (
      <EmptyState
        title={t("platform.tenants.empty_filtered.title")}
        description={t("platform.tenants.empty_filtered.description")}
        action={
          <Link href="/admin/tenants" className={buttonClasses({ variant: "outline" })}>
            {t("platform.tenants.filter.reset")}
          </Link>
        }
      />
    ) : (
      <EmptyState
        title={t("platform.tenants.empty.title")}
        description={t("platform.tenants.empty.description")}
      />
    );
  } else {
    body = (
      <>
        <TenantTable tenants={list.data.tenants} locale={locale} t={t} />
        <TenantPagination
          query={query}
          page={list.data.page}
          pageSize={list.data.pageSize}
          total={list.data.total}
          t={t}
        />
      </>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-h1 text-text">{t("platform.tenants.title")}</h1>
        {list.ok ? (
          <p className="text-body-sm text-text-secondary">
            {t("platform.tenants.count", { count: list.data.total })}
          </p>
        ) : null}
      </div>
      <TenantFilters query={query} plans={plans} t={t} />
      {body}
    </div>
  );
}

function TenantsLoading() {
  return (
    <div role="status" aria-busy="true" className="flex flex-col gap-4">
      <Skeleton className="h-9 w-1/3" />
      <Skeleton className="h-16 w-full" />
      <Skeleton className="h-64 w-full" />
    </div>
  );
}

export default function TenantsPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<TenantsLoading />}>
      <Tenants searchParams={searchParams} />
    </Suspense>
  );
}
