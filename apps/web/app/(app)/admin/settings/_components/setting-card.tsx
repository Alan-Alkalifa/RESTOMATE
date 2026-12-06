"use client";

import type { FormEvent, ReactNode } from "react";
import { useI18n } from "@/components/i18n/provider";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

/** One setting: a heading, its fields, its own Save button, and what happened. */
export function SettingCard({
  id,
  title,
  onSubmit,
  pending,
  saved,
  formError,
  note,
  children,
}: {
  id: string;
  title: string;
  onSubmit: () => void;
  pending: boolean;
  saved: boolean;
  /** A message key. */
  formError: string | null;
  /** A line under the fields, such as "not used yet". */
  note?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useI18n();
  function submit(event: FormEvent) {
    event.preventDefault();
    onSubmit();
  }
  return (
    <Card as="section" aria-labelledby={id} className="flex flex-col gap-4">
      <h2 id={id} className="text-h3 text-text">
        {title}
      </h2>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        {formError ? (
          <p role="alert" className="rounded-md bg-danger-50 p-3 text-body-sm text-danger-700">
            {t(formError)}
          </p>
        ) : null}
        {children}
        {note ? <p className="text-body-sm text-text-secondary">{note}</p> : null}
        <div className="flex flex-wrap items-center justify-end gap-3">
          {saved ? (
            <p role="status" className="text-body-sm text-success-700">
              {t("platform.settings.saved")}
            </p>
          ) : null}
          <Button type="submit" loading={pending}>
            {t("platform.settings.save")}
          </Button>
        </div>
      </form>
    </Card>
  );
}
