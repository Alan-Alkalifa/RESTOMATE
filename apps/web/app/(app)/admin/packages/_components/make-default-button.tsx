"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useI18n } from "@/components/i18n/provider";
import { Button } from "@/components/ui/button";
import { setDefaultPackage } from "@/lib/actions/platform/packages/actions";

/** Makes this plan the default; the previous default is moved by the server. Busy while it runs. */
export function MakeDefaultButton({ packageId }: { packageId: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function run() {
    if (pending) return;
    setError(null);
    start(async () => {
      try {
        const result = await setDefaultPackage({ packageId });
        if (result.ok) router.refresh();
        else setError(result.error.fieldErrors?.form?.[0] ?? `error.${result.error.code}`);
      } catch {
        setError("error.unavailable");
      }
    });
  }

  return (
    <>
      <Button variant="outline" size="sm" onClick={run} loading={pending}>
        {t("platform.packages.make_default")}
      </Button>
      {error ? (
        <p role="alert" className="text-body-sm text-danger-700">
          {t(error)}
        </p>
      ) : null}
    </>
  );
}
