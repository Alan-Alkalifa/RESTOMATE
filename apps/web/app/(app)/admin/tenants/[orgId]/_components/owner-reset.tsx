"use client";

import { useState, useTransition } from "react";
import { useI18n } from "@/components/i18n/provider";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { sendOwnerPasswordReset } from "@/lib/actions/platform/tenants/actions";

/** Sends one owner a password reset email, after a confirmation. Busy while it runs; says what happened. */
export function OwnerReset({ orgId, userId }: { orgId: string; userId: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [pending, start] = useTransition();

  function close() {
    if (pending) return;
    setOpen(false);
    setError(null);
  }

  function send() {
    if (pending) return;
    setError(null);
    start(async () => {
      try {
        const result = await sendOwnerPasswordReset({ orgId, userId });
        if (result.ok) {
          setOpen(false);
          setSent(true);
        } else setError(result.error.fieldErrors?.form?.[0] ?? `error.${result.error.code}`);
      } catch {
        setError("error.unavailable");
      }
    });
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          setSent(false);
          setOpen(true);
        }}
      >
        {t("platform.tenant.reset.action")}
      </Button>
      {sent ? (
        <p role="status" className="text-body-sm text-success-700">
          {t("platform.tenant.reset.sent")}
        </p>
      ) : null}
      <Modal
        open={open}
        onClose={close}
        closeLabel={t("common.close")}
        title={t("platform.tenant.reset.title")}
        description={t("platform.tenant.reset.description")}
        footer={
          <>
            <Button variant="ghost" onClick={close} disabled={pending}>
              {t("common.cancel")}
            </Button>
            <Button onClick={send} loading={pending}>
              {t("platform.tenant.reset.confirm")}
            </Button>
          </>
        }
      >
        {error ? (
          <p role="alert" className="rounded-md bg-danger-50 p-3 text-body-sm text-danger-700">
            {t(error)}
          </p>
        ) : null}
      </Modal>
    </div>
  );
}
