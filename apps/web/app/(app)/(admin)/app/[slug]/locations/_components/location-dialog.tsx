"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useI18n } from "@/components/i18n/provider";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import {
  TimezoneSelect,
  bpsToPercent,
  percentToBps,
} from "@/app/(app)/(onboarding)/_components/location-fields";
import {
  createLocation,
  updateLocation,
  type ManagedLocation,
} from "@/lib/actions/locations/actions";
import { locationSchema, updateLocationSchema } from "@/lib/actions/locations/schemas";
import { messages } from "@/messages";
import { errorMessageKey, fieldMessageKey } from "../_lib/model";

const FORM_ID = "location-form";
const FIELDS = ["name", "address", "timezone", "taxBps", "serviceChargeBps", "currency"] as const;

/** Add a location, or edit one: the whole form is sent each time (the server replaces every field). */
export function LocationDialog({
  orgId,
  location,
  onClose,
  onDone,
}: {
  orgId: string;
  /** Absent when adding. */
  location?: ManagedLocation;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useI18n();
  const [pending, startTransition] = useTransition();
  const [name, setName] = useState(location?.name ?? "");
  const [address, setAddress] = useState(location?.address ?? "");
  const [timezone, setTimezone] = useState(location?.timezone ?? "Asia/Jakarta");
  const [tax, setTax] = useState(bpsToPercent(location?.taxBps ?? 1100));
  const [service, setService] = useState(bpsToPercent(location?.serviceChargeBps ?? 0));
  const [taxOnService, setTaxOnService] = useState(location?.taxOnService ?? true); // on by default (PB1)
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    setFormError(null);
    const input = {
      orgId,
      ...(location ? { locationId: location.id, currency: location.currency } : {}),
      name,
      address,
      timezone,
      taxBps: percentToBps(tax),
      serviceChargeBps: percentToBps(service),
      taxOnService,
      // Stored only until totals apply it (locations.md): kept as it is, never offered.
      taxInclusive: location?.taxInclusive ?? false,
    };
    // The same schema the server runs: catch what we can before the round trip.
    const parsed = (location ? updateLocationSchema : locationSchema).safeParse(input);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const field = String(issue.path[0] ?? "form");
        if (!next[field] && issue.message in messages.en) next[field] = t(issue.message);
      }
      setErrors(next);
      return;
    }
    setErrors({});
    startTransition(async () => {
      try {
        const result = await (location ? updateLocation(input) : createLocation(input));
        if (result.ok) {
          onDone();
          return;
        }
        const next: Record<string, string> = {};
        for (const field of FIELDS) {
          const key = fieldMessageKey(result.error, field);
          if (key) next[field] = t(key);
        }
        setErrors(next);
        if (Object.keys(next).length === 0 || result.error.fieldErrors?.form) {
          setFormError(t(errorMessageKey(result.error)));
        }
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
      title={
        location
          ? t("locations.screen.edit.title", { name: location.name })
          : t("locations.screen.create.title")
      }
      description={
        location ? t("locations.screen.edit.description") : t("locations.screen.create.description")
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" form={FORM_ID} loading={pending}>
            {location ? t("locations.screen.edit.submit") : t("locations.screen.create.submit")}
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
        <Field label={t("onboarding.field.location_name")} error={errors.name} required>
          <Input name="name" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field
          label={`${t("onboarding.field.address")} (${t("onboarding.field.optional")})`}
          error={errors.address}
        >
          <Textarea
            name="address"
            autoComplete="street-address"
            rows={3}
            value={address}
            onChange={(e) => setAddress(e.target.value)}
          />
        </Field>
        <Field label={t("onboarding.field.timezone")} error={errors.timezone}>
          <TimezoneSelect name="timezone" value={timezone} onChange={setTimezone} />
        </Field>
        <Field
          label={t("onboarding.field.tax")}
          helper={t("onboarding.field.tax_helper")}
          error={errors.taxBps}
        >
          <Input
            name="tax"
            inputMode="decimal"
            numeric
            suffix="%"
            value={tax}
            onChange={(e) => setTax(e.target.value)}
          />
        </Field>
        <Field
          label={t("onboarding.field.service")}
          helper={t("onboarding.field.service_helper")}
          error={errors.serviceChargeBps}
        >
          <Input
            name="service"
            inputMode="decimal"
            numeric
            suffix="%"
            value={service}
            onChange={(e) => setService(e.target.value)}
          />
        </Field>
        <Checkbox
          name="taxOnService"
          label={t("onboarding.field.tax_on_service")}
          checked={taxOnService}
          onChange={(e) => setTaxOnService(e.target.checked)}
        />
      </form>
    </Modal>
  );
}
