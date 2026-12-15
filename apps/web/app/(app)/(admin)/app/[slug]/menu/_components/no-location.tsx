"use client";

import { useI18n } from "@/components/i18n/provider";
import { EmptyState } from "@/components/ui/empty-state";

export function NoLocation() {
  const { t } = useI18n();
  return (
    <EmptyState
      title={t("menu.here.no_location.title")}
      description={t("menu.here.no_location.description")}
    />
  );
}
