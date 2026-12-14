"use client";

import Link from "next/link";
import { useI18n } from "@/components/i18n/provider";
import { buttonClasses } from "@/components/ui/button-variants";
import { EmptyState } from "@/components/ui/empty-state";

/** Nothing to edit: the item isn't there, or there is no category to put one in. */
export function EditorEmpty({
  kind,
  listHref,
}: {
  kind: "not_found" | "no_category";
  listHref: string;
}) {
  const { t } = useI18n();
  return (
    <EmptyState
      title={t(`menu.editor.${kind}.title`)}
      description={t(`menu.editor.${kind}.description`)}
      action={
        <Link href={listHref} className={buttonClasses({ variant: "outline" })}>
          {t("menu.editor.back")}
        </Link>
      }
    />
  );
}
