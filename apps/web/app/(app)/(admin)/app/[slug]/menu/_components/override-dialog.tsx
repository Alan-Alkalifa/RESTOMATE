"use client";

import { useState, useTransition, type FormEvent } from "react";
import { formatMoney } from "@/components/i18n/format";
import { useI18n } from "@/components/i18n/provider";
import { errorMessageKey, fieldMessageKey } from "@/components/shell/action-error";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { setMenuOverride } from "@/lib/actions/menu/actions";
import { overrideSchema } from "@/lib/actions/menu/schemas";
import type { Row } from "../_lib/availability";
import { digits } from "../_lib/editor";

const FORM_ID = "override-form";

/** This location's price and visibility for one item or variant. A failed save keeps the input. */
export function OverrideDialog({
  orgId,
  locationId,
  itemId,
  name,
  row,
  hasPrice,
  onClose,
  onSaved,
}: {
  orgId: string;
  locationId: string;
  itemId: string;
  name: string;
  row: Row;
  /** Off for an item sold by variant: each variant has its own price. */
  hasPrice: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const [pending, startTransition] = useTransition();
  const current = row.priceOverridden ? String(row.price) : "";
  const [price, setPrice] = useState(current);
  const [hidden, setHidden] = useState(row.hidden ?? false);
  const [priceError, setPriceError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  // Saving sends both fields, so it needs to know the one it may not change.
  const canSave = row.hidden !== null;
  const canReset = row.priceOverridden || row.hidden === true;

  function send(priceOverride: string, isAvailable: boolean) {
    if (pending) return;
    const input = {
      orgId,
      locationId,
      itemId,
      ...(row.variantId ? { variantId: row.variantId } : {}),
      priceOverride,
      isAvailable,
    };
    setPriceError(null);
    setFormError(null);
    const parsed = overrideSchema.safeParse(input);
    if (!parsed.success) return setPriceError(t("menu.price.invalid"));
    startTransition(async () => {
      try {
        const result = await setMenuOverride(input);
        if (result.ok) return onSaved();
        const key = fieldMessageKey(result.error, "priceOverride");
        if (key) setPriceError(t(key));
        else setFormError(t(errorMessageKey(result.error)));
      } catch {
        setFormError(t("error.unavailable"));
      }
    });
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    send(price, !hidden);
  }

  return (
    <Modal
      open
      dismissOnBackdrop={false}
      onClose={onClose}
      closeLabel={t("common.close")}
      title={t("menu.here.change_title", { name })}
      description={t("menu.here.change_description")}
      footer={
        <>
          {canReset && (
            <Button variant="ghost" className="mr-auto" onClick={() => send("", true)}>
              {t("menu.here.reset")}
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          {canSave && (
            <Button type="submit" form={FORM_ID} loading={pending}>
              {t("menu.here.save")}
            </Button>
          )}
        </>
      }
    >
      <form id={FORM_ID} method="post" noValidate onSubmit={submit} className="flex flex-col gap-4">
        {formError && (
          <p role="alert" className="rounded-md bg-danger-50 p-3 text-body-sm text-danger-700">
            {formError}
          </p>
        )}
        {!canSave && <p className="text-body text-text-secondary">{t("menu.here.unavailable")}</p>}
        {canSave && hasPrice && (
          <Field
            label={t("menu.here.price")}
            helper={t("menu.here.price_help", { price: formatMoney(row.menuPrice) })}
            error={priceError ?? undefined}
          >
            <Input
              numeric
              prefix="Rp"
              inputMode="numeric"
              value={price}
              onChange={(e) => setPrice(digits(e.target.value))}
            />
          </Field>
        )}
        {canSave && (
          <Checkbox
            label={t("menu.here.show")}
            checked={!hidden}
            onChange={(e) => setHidden(!e.target.checked)}
          />
        )}
      </form>
    </Modal>
  );
}
