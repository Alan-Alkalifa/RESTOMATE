"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useI18n } from "@/components/i18n/provider";
import { errorMessageKey, fieldMessageKey } from "@/components/shell/action-error";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { renameStation, setStationActive } from "@/lib/actions/venue/stations";
import { renameStationSchema } from "@/lib/actions/venue/schemas";
import { messages } from "@/messages";

type Ids = { orgId: string; locationId: string };
type Target = { id: string; name: string };

const FORM_ID = "rename-station-form";

export function RenameStationDialog({
  ids,
  station,
  onClose,
  onDone,
}: {
  ids: Ids;
  station: Target;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useI18n();
  const [pending, startTransition] = useTransition();
  const [name, setName] = useState(station.name);
  const [error, setError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    setFormError(null);
    const input = { ...ids, stationId: station.id, name };
    const parsed = renameStationSchema.safeParse(input);
    if (!parsed.success) {
      const key = parsed.error.issues.find((i) => i.path[0] === "name")?.message ?? "";
      setError(key in messages.en ? t(key) : t("error.validation"));
      return;
    }
    setError(undefined);
    startTransition(async () => {
      try {
        const result = await renameStation(input);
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
      title={t("venue.stations.rename.title", { name: station.name })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" form={FORM_ID} loading={pending}>
            {t("venue.stations.rename.submit")}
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
        <Field label={t("venue.stations.name")} error={error} required>
          <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
      </form>
    </Modal>
  );
}

/** Deactivating says where the station's categories go before it happens. */
export function DeactivateStationDialog({
  ids,
  station,
  fallback,
  categories,
  onClose,
  onDone,
}: {
  ids: Ids;
  station: Target;
  /** The default station's name. */
  fallback: string;
  /** Names of the categories routed to this station. */
  categories: string[];
  onClose: () => void;
  onDone: () => void;
}) {
  const { t, number } = useI18n();
  const [pending, startTransition] = useTransition();
  const [formError, setFormError] = useState<string | null>(null);
  const title = t("venue.stations.deactivate.title", { name: station.name });

  function confirm() {
    if (pending) return;
    setFormError(null);
    startTransition(async () => {
      try {
        const result = await setStationActive({ ...ids, stationId: station.id, active: false });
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
      title={title}
      description={
        categories.length === 0
          ? t("venue.stations.deactivate.none", { fallback })
          : t("venue.stations.deactivate.moves", { count: number(categories.length), fallback })
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="danger" loading={pending} onClick={confirm}>
            {t("venue.stations.deactivate.submit")}
          </Button>
        </>
      }
    >
      {formError && (
        <p role="alert" className="rounded-md bg-danger-50 p-3 text-body-sm text-danger-700">
          {formError}
        </p>
      )}
      {categories.length > 0 ? (
        <ul className="list-disc pl-5 text-body text-text">
          {categories.map((name) => (
            <li key={name} className="break-words">
              {name}
            </li>
          ))}
        </ul>
      ) : (
        <span className="sr-only">{title}</span>
      )}
    </Modal>
  );
}
