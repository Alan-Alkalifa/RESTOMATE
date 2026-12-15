"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useI18n } from "@/components/i18n/provider";
import { errorMessageKey, fieldMessageKey } from "@/components/shell/action-error";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { createTable, setTableActive, updateTable } from "@/lib/actions/venue/actions";
import type { Area, FloorTable } from "@/lib/actions/venue/read";
import { createTableSchema, updateTableSchema } from "@/lib/actions/venue/schemas";
import { messages } from "@/messages";
import { GRID, SHAPES, type Pose, type Shape } from "../_lib/plan";

type Ids = { orgId: string; locationId: string };
const FORM_ID = "table-form";
const FIELDS = ["label", "capacity", "areaId"] as const;
/** The refusal that means the plan has no more table slots. */
export const TABLE_LIMIT_KEY = "venue.table.limit";

/** Add a table to an area, or edit one: label, seats and (when editing) the area it is in. */
export function TableDialog({
  ids,
  areas,
  areaId,
  table,
  placeAt,
  onPlace,
  onClose,
  onDone,
  onLimit,
}: {
  ids: Ids;
  areas: Area[];
  /** The area to add into. */
  areaId: string;
  /** Absent when adding. */
  table?: FloorTable;
  /** Where a new table starts in the chosen area, on the grid. */
  placeAt?: (areaId: string) => { x: number; y: number };
  /**
   * A new table is being sent to this place. The function returned takes the answer: the new table's
   * id, or `null` when there is no table after all.
   */
  onPlace?: (areaId: string, pose: Pose) => (tableId: string | null) => void;
  onClose: () => void;
  onDone: () => void;
  /** The plan has no more table slots. */
  onLimit: () => void;
}) {
  const { t } = useI18n();
  const [pending, startTransition] = useTransition();
  const [label, setLabel] = useState(table?.label ?? "");
  const [capacity, setCapacity] = useState(String(table?.capacity ?? 4));
  const [area, setArea] = useState(table?.areaId ?? areaId);
  const [shape, setShape] = useState<Shape>("square");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    setFormError(null);
    const base = { ...ids, areaId: area, label, capacity };
    const place = table ? null : (placeAt?.(area) ?? { x: GRID / 2, y: GRID / 2 });
    const input = table
      ? { ...base, tableId: table.id }
      : { ...base, shape, rotation: 0, ...place };
    // The same schema the server runs: catch what we can before the round trip.
    const parsed = (table ? updateTableSchema : createTableSchema).safeParse(input);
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
    const settle = place ? onPlace?.(area, { ...place, shape, rotation: 0 }) : undefined;
    startTransition(async () => {
      try {
        const result = await (table ? updateTable(input) : createTable(input));
        if (result.ok) {
          if (result.data) settle?.(result.data.tableId);
          return onDone();
        }
        settle?.(null);
        const next: Record<string, string> = {};
        for (const field of FIELDS) {
          const key = fieldMessageKey(result.error, field);
          if (key) next[field] = t(key);
        }
        setErrors(next);
        if (result.error.fieldErrors?.form?.includes(TABLE_LIMIT_KEY)) onLimit();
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
        table ? t("venue.table.edit.title", { label: table.label }) : t("venue.table.add.title")
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" form={FORM_ID} loading={pending}>
            {table ? t("venue.table.edit.submit") : t("venue.table.add.submit")}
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
        <Field label={t("venue.table.field.label")} error={errors.label} required>
          <Input
            name="label"
            autoFocus
            autoComplete="off"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
          />
        </Field>
        <Field label={t("venue.table.field.capacity")} error={errors.capacity} required>
          <Input
            name="capacity"
            inputMode="numeric"
            numeric
            value={capacity}
            onChange={(e) => setCapacity(e.target.value)}
          />
        </Field>
        <Field label={t("venue.table.field.area")} error={errors.areaId}>
          <Select name="areaId" value={area} onChange={(e) => setArea(e.target.value)}>
            {areas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
        </Field>
        {!table && (
          <Field label={t("venue.table.field.shape")}>
            <Select name="shape" value={shape} onChange={(e) => setShape(e.target.value as Shape)}>
              {SHAPES.map((s) => (
                <option key={s} value={s}>
                  {t(`venue.floor.shape.${s}`)}
                </option>
              ))}
            </Select>
          </Field>
        )}
      </form>
    </Modal>
  );
}

/** Deactivating frees a slot of the plan; nothing is deleted. */
export function DeactivateTableDialog({
  ids,
  table,
  onClose,
  onDone,
}: {
  ids: Ids;
  table: FloorTable;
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
        const result = await setTableActive({ ...ids, tableId: table.id, active: false });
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
      title={t("venue.table.deactivate.title", { label: table.label })}
      description={t("venue.table.deactivate.description")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="danger" loading={pending} onClick={confirm}>
            {t("venue.table.deactivate.submit")}
          </Button>
        </>
      }
    >
      {formError ? (
        <p role="alert" className="rounded-md bg-danger-50 p-3 text-body-sm text-danger-700">
          {formError}
        </p>
      ) : (
        <span className="sr-only">{t("venue.table.deactivate.title", { label: table.label })}</span>
      )}
    </Modal>
  );
}
