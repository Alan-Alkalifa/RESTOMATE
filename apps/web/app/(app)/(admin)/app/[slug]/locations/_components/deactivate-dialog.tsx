"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useI18n } from "@/components/i18n/provider";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { setLocationActive, type ManagedLocation } from "@/lib/actions/locations/actions";
import { setLocationActiveSchema } from "@/lib/actions/locations/schemas";
import { messages } from "@/messages";
import { errorMessageKey, fieldMessageKey } from "../_lib/model";

const FORM_ID = "deactivate-location-form";

/** Deactivating asks for a reason (kept in the audit log). Locations are never deleted. */
export function DeactivateDialog({
  orgId,
  location,
  onClose,
  onDone,
}: {
  orgId: string;
  location: ManagedLocation;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useI18n();
  const [pending, startTransition] = useTransition();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    setFormError(null);
    const input = { orgId, locationId: location.id, active: false, reason };
    const parsed = setLocationActiveSchema.safeParse(input);
    if (!parsed.success) {
      const key = parsed.error.issues[0]?.message ?? "";
      setError(key in messages.en ? t(key) : t("error.validation"));
      return;
    }
    setError(undefined);
    startTransition(async () => {
      try {
        const result = await setLocationActive(input);
        if (result.ok) {
          onDone();
          return;
        }
        const key = fieldMessageKey(result.error, "reason");
        if (key) setError(t(key));
        else setFormError(t(errorMessageKey(result.error)));
      } catch {
        setFormError(t("error.unavailable"));
      }
    });
  }

  return (
    <Modal
      open
      onClose={onClose}
      closeLabel={t("common.close")}
      dismissOnBackdrop={false}
      title={t("locations.screen.deactivate.title", { name: location.name })}
      description={t("locations.screen.deactivate.description")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" form={FORM_ID} variant="danger" loading={pending}>
            {t("locations.screen.deactivate.submit")}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} method="post" onSubmit={submit} noValidate className="flex flex-col gap-4">
        {formError && (
          <p role="alert" className="rounded-md bg-danger-50 p-3 text-body-sm text-danger-700">
            {formError}
          </p>
        )}
        <Field
          label={t("locations.screen.deactivate.reason")}
          helper={t("locations.screen.deactivate.reason_helper")}
          error={error}
          required
        >
          <Textarea
            name="reason"
            autoFocus
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
      </form>
    </Modal>
  );
}
