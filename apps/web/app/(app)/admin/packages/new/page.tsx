import Link from "next/link";
import { Suspense } from "react";
import { getTranslate } from "@/components/i18n/server";
import { PackageForm } from "../_components/package-form";

async function NewPackage() {
  const { t } = await getTranslate();
  return (
    <div className="flex flex-col gap-6">
      <Link
        href="/admin/packages"
        className="self-start text-body-sm text-secondary-700 underline-offset-2 hover:underline"
      >
        {t("platform.package.back")}
      </Link>
      <h1 className="text-h1 text-text">{t("platform.package.create.title")}</h1>
      <PackageForm affected={0} />
    </div>
  );
}

export default function NewPackagePage() {
  return (
    <Suspense fallback={<span className="skeleton block h-8 w-1/3 rounded-md" />}>
      <NewPackage />
    </Suspense>
  );
}
