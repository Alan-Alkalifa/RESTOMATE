import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getTranslate } from "@/components/i18n/server";
import { FreshOnReturn } from "@/components/shell/fresh-on-return";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { listPackages } from "@/lib/actions/platform/packages/actions";
import { listTenants } from "@/lib/actions/platform/tenants/actions";
import { LoadError } from "../../tenants/_components/load-error";
import { ArchiveButton } from "../_components/archive-dialog";
import { MakeDefaultButton } from "../_components/make-default-button";
import { PackageForm } from "../_components/package-form";

/** One plan. There is no "get one" action, so it is found in the list. */
async function Editor({ params }: { params: Promise<{ packageId: string }> }) {
  const { packageId } = await params;
  const [{ t }, list] = await Promise.all([getTranslate(), listPackages()]);
  if (!list.ok) return <LoadError titleKey="platform.packages.error.title" />;
  const pkg = list.data.packages.find((p) => p.id === packageId);
  if (!pkg) notFound();
  // How many restaurants a change reaches. A failed count is shown as unknown, never as zero.
  const tenants = await listTenants({ packageKey: pkg.key, pageSize: 1 });
  const affected = tenants.ok ? tenants.data.total : null;

  return (
    <FreshOnReturn fallback={<Skeleton className="h-64 w-full" />}>
      <div className="flex flex-col gap-6">
        <Link
          href="/admin/packages"
          className="self-start text-body-sm text-secondary-700 underline-offset-2 hover:underline"
        >
          {t("platform.package.back")}
        </Link>
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex flex-col gap-2">
            <h1 className="text-h1 text-text">
              {t("platform.package.edit.title", { name: pkg.name })}
            </h1>
            <span className="flex flex-wrap gap-1">
              <Badge tone={pkg.isActive ? "success" : "neutral"}>
                {t(
                  pkg.isActive
                    ? "platform.packages.state.active"
                    : "platform.packages.state.archived",
                )}
              </Badge>
              {pkg.isDefault ? (
                <Badge tone="info">{t("platform.packages.badge.default")}</Badge>
              ) : null}
            </span>
            {pkg.isDefault ? (
              <p className="text-body-sm text-text-secondary">
                {t("platform.package.default_note")}
              </p>
            ) : null}
            {!pkg.isActive ? (
              <p className="text-body-sm text-text-secondary">
                {t("platform.package.archived_note")}
              </p>
            ) : null}
          </div>
          {pkg.isActive ? (
            <div className="flex flex-wrap items-center gap-2">
              {!pkg.isDefault ? <MakeDefaultButton packageId={pkg.id} /> : null}
              <ArchiveButton
                packageId={pkg.id}
                name={pkg.name}
                isDefault={pkg.isDefault}
                size="md"
              />
            </div>
          ) : null}
        </header>
        {/* Keyed by the saved values, so the form starts from what the server now holds. */}
        <PackageForm key={JSON.stringify(pkg)} pkg={pkg} affected={affected} />
      </div>
    </FreshOnReturn>
  );
}

export default function PackagePage({ params }: { params: Promise<{ packageId: string }> }) {
  return (
    <Suspense fallback={<Skeleton className="h-64 w-full" />}>
      <Editor params={params} />
    </Suspense>
  );
}
