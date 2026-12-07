"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { useI18n } from "@/components/i18n/provider";
import { ErrorState } from "@/components/ui/error-state";

/** A platform read failed. Nothing was changed; "Try again" reads it again. */
export function LoadError({ titleKey }: { titleKey: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <ErrorState
      title={t(titleKey)}
      description={t("platform.tenants.error.description")}
      retryLabel={t("common.retry")}
      retrying={pending}
      onRetry={() => start(() => router.refresh())}
    />
  );
}
