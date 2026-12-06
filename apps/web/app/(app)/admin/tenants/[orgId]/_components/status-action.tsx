"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition, type FormEvent } from "react";
import { useI18n } from "@/components/i18n/provider";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { setTenantStatus } from "@/lib/actions/platform/tenants/status";
import {
  STATUS_REASON_MAX,
  setTenantStatusSchema,
} from "@/lib/actions/platform/tenants/status-schemas";

type Failure = { code: string; fieldErrors?: Record<string, string[]> };

/**
 * Suspend or reactivate, with a typed reason. A dialog names the restaurant and the effect; the
 * reason is required and says who sees it. On success the detail is read again. The button is busy
 * while it runs, so a double click cannot send two requests.
 */
export function StatusAction({
  orgId,
  name,
  status,
}: {
  orgId: string;
  name: string;
  status: "active" | "suspended";
}) {
  const { t } = useI18n();
  const router = useRouter();
  const formId = useId();
  const next = status === "active" ? "suspended" : "active";
  const key = next === "suspended" ? "suspend" : "reactivate";
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<Failure | null>(null);
  const [pending, start] = useTransition();

  function close() {
    if (pending) return;
    setOpen(false);
    setError(null);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    const input = { orgId, status: next, reason };
    const parsed = setTenantStatusSchema.safeParse(input);
    if (!parsed.success) {
      const fieldErrors: Record<string, string[]> = {};
      for (const issue of parsed.error.issues) {
        (fieldErrors[String(issue.path[0] ?? "form")] ??= []).push(issue.message);
      }
      return setError({ code: "validation", fieldErrors });
    }
    setError(null);
    start(async () => {
      try {
        const result = await setTenantStatus(input);
        if (result.ok) {
          setOpen(false);
          setReason("");
          router.refresh();
        } else setError(result.error);
      } catch {
        setError({ code: "unavailable" });
      }
    });
  }

  const reasonError = error?.fieldErrors?.reason?.[0];
  const formError =
    error?.fieldErrors?.form?.[0] ??
    (error && error.code !== "validation" ? `error.${error.code}` : undefined);

  return (
    <>
      <Button variant={next === "suspended" ? "danger" : "primary"} onClick={() => setOpen(true)}>
        {t(`platform.tenant.${key}.action`)}
      </Button>
      <Modal
        open={open}
        onClose={close}
        closeLabel={t("common.close")}
        dismissOnBackdrop={false}
        title={t(`platform.tenant.${key}.title`, { name })}
        description={t(`platform.tenant.${key}.description`)}
        footer={
          <>
            <Button variant="ghost" onClick={close} disabled={pending}>
              {t("common.cancel")}
            </Button>
            <Button
              type="submit"
              form={formId}
              variant={next === "suspended" ? "danger" : "primary"}
              loading={pending}
            >
              {t(`platform.tenant.${key}.confirm`)}
            </Button>
          </>
        }
      >
        <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-4">
          {formError ? (
            <p role="alert" className="rounded-md bg-danger-50 p-3 text-body-sm text-danger-700">
              {t(formError)}
            </p>
          ) : null}
          <Field
            label={t("platform.tenant.reason.label")}
            helper={t("platform.tenant.reason.helper")}
            error={reasonError ? t(reasonError) : undefined}
            required
          >
            <Textarea
              name="reason"
              rows={4}
              maxLength={STATUS_REASON_MAX * 2}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </Field>
        </form>
      </Modal>
    </>
  );
}
