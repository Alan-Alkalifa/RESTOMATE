"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useI18n } from "@/components/i18n/provider";
import { errorMessageKey } from "@/components/shell/action-error";
import { Button, IconButton } from "@/components/ui/button";
import { Checkbox, Field, Input } from "@/components/ui/field";
import { Icon } from "@/components/ui/icons";
import { Modal } from "@/components/ui/modal";
import { deleteModifierGroup, saveModifierGroup } from "@/lib/actions/menu/actions";
import type { MenuGroup } from "@/lib/actions/menu/read";
import { saveGroupSchema } from "@/lib/actions/menu/schemas";
import { choiceRule, digits, issuesByPath } from "../_lib/editor";

type Row = { key: number; id?: string; name: string; priceDelta: string; isActive: boolean };
const FORM_ID = "modifier-group-form";

/**
 * A modifier group with its modifiers, saved on its own. Without `group` it creates one, for the
 * item to attach. With `group` it edits or deletes one; a group is shared by the items that use it.
 */
export function GroupDialog({
  orgId,
  group = null,
  usedBy = 0,
  onClose,
  onSaved,
  onDeleted,
}: {
  orgId: string;
  group?: MenuGroup | null;
  /** How many saved items have this group, archived ones included. */
  usedBy?: number;
  onClose: () => void;
  onSaved: (group: MenuGroup) => void;
  onDeleted?: () => void;
}) {
  const { t, number } = useI18n();
  const [pending, startTransition] = useTransition();
  const [name, setName] = useState(group?.name ?? "");
  const [min, setMin] = useState(String(group?.minSelect ?? 0));
  const [max, setMax] = useState(String(group?.maxSelect ?? 1));
  const [rows, setRows] = useState<Row[]>(() =>
    group
      ? group.modifiers.map((m, i) => ({
          key: i + 1,
          id: m.id,
          name: m.name,
          priceDelta: m.priceDelta ? String(m.priceDelta) : "",
          isActive: m.isActive,
        }))
      : [{ key: 1, name: "", priceDelta: "", isActive: true }],
  );
  const [deleting, setDeleting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const input = {
    orgId,
    ...(group ? { id: group.id } : {}),
    name,
    minSelect: min === "" ? Number.NaN : Number(min),
    maxSelect: max === "" ? Number.NaN : Number(max),
    // Rows left out are removed from the group; a kept `id` keeps the modifier.
    modifiers: rows.map((r) => ({
      ...(r.id ? { id: r.id } : {}),
      name: r.name,
      priceDelta: r.priceDelta,
      isActive: r.isActive,
    })),
  };
  const parsed = saveGroupSchema.safeParse(input);
  const issues = parsed.success ? {} : issuesByPath(parsed.error.issues);
  // The bounds explain themselves while typing; names wait for the first try to save.
  const boundsError = issues.minSelect ?? issues.maxSelect;
  const error = (path: string) => (submitted && issues[path] ? t(issues[path]) : undefined);
  const rule = choiceRule(input.minSelect, input.maxSelect);

  const update = (key: number, change: Partial<Row>) =>
    setRows((all) => all.map((r) => (r.key === key ? { ...r, ...change } : r)));

  function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    setSubmitted(true);
    setFormError(null);
    if (!parsed.success) return;
    const values = parsed.data;
    startTransition(async () => {
      try {
        const result = await saveModifierGroup(input);
        if (!result.ok) return setFormError(t(errorMessageKey(result.error)));
        onSaved({
          id: result.data.id,
          name: values.name,
          minSelect: values.minSelect,
          maxSelect: values.maxSelect,
          sortOrder: group?.sortOrder ?? 0,
          modifiers: values.modifiers.map((m, i) => ({
            id: m.id ?? `${result.data.id}:${i}`,
            name: m.name,
            priceDelta: m.priceDelta,
            isActive: m.isActive,
            sortOrder: i,
          })),
        });
      } catch {
        setFormError(t("error.unavailable"));
      }
    });
  }

  function remove() {
    if (!group || pending) return;
    setFormError(null);
    startTransition(async () => {
      try {
        const result = await deleteModifierGroup({ orgId, id: group.id });
        if (result.ok) return onDeleted?.();
        setFormError(
          result.error.fieldErrors?.form?.includes("menu.in_use")
            ? t("menu.group.in_use")
            : t(errorMessageKey(result.error)),
        );
      } catch {
        setFormError(t("error.unavailable"));
      }
    });
  }

  const alert = formError && (
    <p role="alert" className="rounded-md bg-danger-50 p-3 text-body-sm text-danger-700">
      {formError}
    </p>
  );
  const shared = group && (
    <p className="rounded-md bg-warning-50 p-3 text-body-sm text-warning-700">
      {usedBy === 0
        ? t("menu.group.unused")
        : usedBy === 1
          ? t("menu.group.used_by_one")
          : t("menu.group.used_by", { count: number(usedBy) })}
    </p>
  );

  if (group && deleting) {
    return (
      <Modal
        open
        onClose={onClose}
        closeLabel={t("common.close")}
        title={t("menu.group.delete.title", { name: group.name })}
        description={t("menu.group.delete.description")}
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button variant="danger" loading={pending} onClick={remove}>
              {t("menu.group.delete.submit")}
            </Button>
          </>
        }
      >
        {alert || shared}
      </Modal>
    );
  }

  return (
    <Modal
      open
      size="wide"
      dismissOnBackdrop={false}
      onClose={onClose}
      closeLabel={t("common.close")}
      title={t(group ? "menu.group.edit" : "menu.group.new")}
      footer={
        <>
          {group && (
            <Button
              variant="ghost"
              className="mr-auto"
              onClick={() => {
                setFormError(null);
                setDeleting(true);
              }}
            >
              {t("menu.group.delete.submit")}
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" form={FORM_ID} loading={pending}>
            {t(group ? "menu.group.save" : "menu.group.create")}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} method="post" noValidate onSubmit={submit} className="flex flex-col gap-4">
        {alert}
        {shared}
        <Field label={t("menu.group.name")} error={error("name")}>
          <Input value={name} autoComplete="off" onChange={(e) => setName(e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("menu.group.min")}>
            <Input
              numeric
              inputMode="numeric"
              value={min}
              invalid={Boolean(boundsError)}
              onChange={(e) => setMin(digits(e.target.value))}
            />
          </Field>
          <Field label={t("menu.group.max")}>
            <Input
              numeric
              inputMode="numeric"
              value={max}
              invalid={Boolean(boundsError)}
              onChange={(e) => setMax(digits(e.target.value))}
            />
          </Field>
        </div>
        <p
          role="status"
          className={
            boundsError ? "text-body-sm text-danger-700" : "text-body-sm text-text-secondary"
          }
        >
          {boundsError
            ? t(boundsError)
            : rule &&
              t(
                rule.key,
                mapValues(rule.values, (v) => number(v)),
              )}
        </p>

        <fieldset className="flex flex-col gap-3">
          <legend className="text-body font-medium text-text">{t("menu.group.choices")}</legend>
          {rows.map((row, index) => (
            <div key={row.key} className="flex flex-wrap items-start gap-3">
              <div className="min-w-40 flex-1">
                <Field
                  label={t("menu.group.choice_name", { number: index + 1 })}
                  error={error(`modifiers.${index}.name`)}
                >
                  <Input
                    value={row.name}
                    autoComplete="off"
                    onChange={(e) => update(row.key, { name: e.target.value })}
                  />
                </Field>
              </div>
              <div className="w-36">
                <Field
                  label={t("menu.group.choice_price", { number: index + 1 })}
                  error={error(`modifiers.${index}.priceDelta`)}
                >
                  <Input
                    numeric
                    prefix="Rp"
                    inputMode="numeric"
                    value={row.priceDelta}
                    onChange={(e) => update(row.key, { priceDelta: digits(e.target.value) })}
                  />
                </Field>
              </div>
              <Checkbox
                label={t("menu.group.choice_active")}
                checked={row.isActive}
                onChange={(e) => update(row.key, { isActive: e.target.checked })}
              />
              <IconButton
                label={t("menu.group.choice_remove", { number: index + 1 })}
                icon={<Icon name="close" />}
                onClick={() => setRows((all) => all.filter((r) => r.key !== row.key))}
              />
            </div>
          ))}
          <Button
            variant="outline"
            className="self-start"
            onClick={() =>
              setRows((all) => [
                ...all,
                {
                  key: Math.max(0, ...all.map((r) => r.key)) + 1,
                  name: "",
                  priceDelta: "",
                  isActive: true,
                },
              ])
            }
          >
            {t("menu.group.choice_add")}
          </Button>
        </fieldset>
      </form>
    </Modal>
  );
}

function mapValues(values: Record<string, number>, format: (value: number) => string) {
  return Object.fromEntries(Object.entries(values).map(([key, value]) => [key, format(value)]));
}
