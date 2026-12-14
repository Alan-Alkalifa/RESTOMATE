"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useI18n } from "@/components/i18n/provider";
import { errorMessageKey, fieldMessageKey } from "@/components/shell/action-error";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { renameArea, setAreaActive } from "@/lib/actions/venue/actions";
import { renameAreaSchema } from "@/lib/actions/venue/schemas";
import { messages } from "@/messages";

type Target = { id: string; name: string };
type Ids = { orgId: string; locationId: string };

const FORM_ID = "rename-area-form";

export function RenameAreaDialog({
  ids,
  area,
  onClose,
  onDone,
}: {
  ids: Ids;
  area: Target;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useI18n();
  const [pending, startTransition] = useTransition();
  const [name, setName] = useState(area.name);
  const [error, setError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    setFormError(null);
    const input = { ...ids, areaId: area.id, name };
    const parsed = renameAreaSchema.safeParse(input);
    if (!parsed.success) {
      const key = parsed.error.issues.find((i) => i.path[0] === "name")?.message ?? "";
      setError(key in messages.en ? t(key) : t("error.validation"));
      return;
    }
    setError(undefined);
    startTransition(async () => {
      try {
        const result = await renameArea(input);
        if (result.ok) return onDone();
        const key = fieldMessageKey(result.error, "name");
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
      title={t("venue.areas.rename.title", { name: area.name })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" form={FORM_ID} loading={pending}>
            {t("venue.areas.rename.submit")}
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
        <Field label={t("venue.areas.rename.label")} error={error} required>
          <Input name="name" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
      </form>
    </Modal>
  );
}

/** Disabling says what happens to the tables first (venue.md): they stay, but their QR codes stop. */
export function DisableAreaDialog({
  ids,
  area,
  onClose,
  onDone,
}: {
  ids: Ids;
  area: Target;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useI18n();
  const [pending, startTransition] = useTransition();
  const [formError, setFormError] = useState<string | null>(null);

  function confirm() {
    if (pending) return;
    setFormError(null);
    startTransition(async () => {
      try {
        const result = await setAreaActive({ ...ids, areaId: area.id, active: false });
        if (result.ok) return onDone();
        setFormError(t(errorMessageKey(result.error)));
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
      title={t("venue.areas.disable.title", { name: area.name })}
      description={t("venue.areas.disable.description")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="danger" loading={pending} onClick={confirm}>
            {t("venue.areas.disable.submit")}
          </Button>
        </>
      }
    >
      {formError ? (
        <p role="alert" className="rounded-md bg-danger-50 p-3 text-body-sm text-danger-700">
          {formError}
        </p>
      ) : (
        <span className="sr-only">{t("venue.areas.disable.title", { name: area.name })}</span>
      )}
    </Modal>
  );
}
