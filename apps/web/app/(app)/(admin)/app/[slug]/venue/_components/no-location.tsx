"use client";

import { useI18n } from "@/components/i18n/provider";
import { EmptyState } from "@/components/ui/empty-state";

/** A member who reaches no active location has nothing to show here. */
export function NoLocation() {
  const { t } = useI18n();
  return (
    <EmptyState
      title={t("venue.screen.no_location.title")}
      description={t("venue.screen.no_location.description")}
    />
  );
}
