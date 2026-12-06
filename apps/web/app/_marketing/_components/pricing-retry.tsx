"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { useI18n } from "@/components/i18n/provider";
import { ErrorState } from "@/components/ui/error-state";

/** The error state of the pricing page. "Try again" asks the server for the plans again (a failed read is not cached). */
export function PricingRetry() {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <ErrorState
      title={t("marketing.pricing.error.title")}
      description={t("marketing.pricing.error.description")}
      retryLabel={t("common.retry")}
      retrying={pending}
      onRetry={() => start(() => router.refresh())}
    />
  );
}
