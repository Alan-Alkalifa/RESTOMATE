"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { useI18n } from "@/components/i18n/provider";
import { ErrorState } from "@/components/ui/error-state";

/** The checklist could not be read. "Try again" asks the server again; the rest of the dashboard stays. */
export function SetupError() {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <ErrorState
      title={t("setup.error.title")}
      description={t("setup.error.description")}
      retryLabel={t("common.retry")}
      retrying={pending}
      onRetry={() => start(() => router.refresh())}
    />
  );
}
