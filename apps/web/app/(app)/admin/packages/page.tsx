import Link from "next/link";
import { Suspense } from "react";
import { getTranslate } from "@/components/i18n/server";
import { buttonClasses } from "@/components/ui/button-variants";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { listPackages } from "@/lib/actions/platform/packages/actions";
import { LoadError } from "../tenants/_components/load-error";
import { PackageTable } from "./_components/package-table";

/** Every plan, archived ones too. Read fresh on each request: a save must show at once. */
async function Packages() {
  const [{ t }, result] = await Promise.all([getTranslate(), listPackages()]);
  const newLink = (
    <Link href="/admin/packages/new" className={buttonClasses({ variant: "primary" })}>
      {t("platform.packages.new")}
    </Link>
  );
  let body;
  if (!result.ok) body = <LoadError titleKey="platform.packages.error.title" />;
  else if (result.data.packages.length === 0)
    body = (
      <EmptyState
        title={t("platform.packages.empty.title")}
        description={t("platform.packages.empty.description")}
        action={newLink}
      />
    );
  else body = <PackageTable packages={result.data.packages} t={t} />;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-h1 text-text">{t("platform.packages.title")}</h1>
          <p className="text-body-sm text-text-secondary">{t("platform.packages.description")}</p>
        </div>
        {result.ok && result.data.packages.length > 0 ? newLink : null}
      </div>
      {body}
    </div>
  );
}

function PackagesLoading() {
  return (
    <div role="status" aria-busy="true" className="flex flex-col gap-4">
      <Skeleton className="h-9 w-1/3" />
      <Skeleton className="h-64 w-full" />
    </div>
  );
}

export default function PackagesPage() {
  return (
    <Suspense fallback={<PackagesLoading />}>
      <Packages />
    </Suspense>
  );
}
