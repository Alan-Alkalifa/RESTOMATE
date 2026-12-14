"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useI18n } from "@/components/i18n/provider";
import { errorMessageKey, fieldMessageKey } from "@/components/shell/action-error";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { deleteCategory, saveCategory } from "@/lib/actions/menu/actions";
import type { MenuCategory } from "@/lib/actions/menu/read";
import { saveCategorySchema } from "@/lib/actions/menu/schemas";
import { messages } from "@/messages";

const FORM_ID = "category-form";

/**
 * Add a category, or edit one: name, description and whether guests see it. Editing also offers to
 * delete it, which only an empty category allows. A failed save keeps what was typed.
 */
export function CategoryDialog({
  orgId,
  category,
  onClose,
  onSaved,
  onDeleted,
}: {
  orgId: string;
  /** `null` adds one. */
  category: MenuCategory | null;
  onClose: () => void;
  onSaved: (id: string) => void;
  onDeleted: () => void;
}) {
  const { t } = useI18n();
  const [pending, startTransition] = useTransition();
  const [name, setName] = useState(category?.name ?? "");
  const [description, setDescription] = useState(category?.description ?? "");
  const [isActive, setActive] = useState(category?.isActive ?? true);
  const [errors, setErrors] = useState<{ name?: string; description?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    const input = {
      orgId,
      ...(category ? { id: category.id } : {}),
      name,
      description,
      isActive,
    };
    setFormError(null);
    const parsed = saveCategorySchema.safeParse(input);
    if (!parsed.success) {
      const keyOf = (field: string) => {
        const key = parsed.error.issues.find((i) => i.path[0] === field)?.message;
        return key && key in messages.en ? t(key) : undefined;
      };
      const shown = { name: keyOf("name"), description: keyOf("description") };
      setErrors(shown);
      // Something the form has no field for: never fail in silence.
      if (!shown.name && !shown.description) setFormError(t("error.validation"));
      return;
    }
    setErrors({});
    startTransition(async () => {
      try {
        const result = await saveCategory(input);
        if (result.ok) return onSaved(result.data.id);
        const nameKey = fieldMessageKey(result.error, "name");
        if (nameKey) setErrors({ name: t(nameKey) });
        else setFormError(t(errorMessageKey(result.error)));
      } catch {
        setFormError(t("error.unavailable"));
      }
    });
  }

  function remove() {
    if (!category || pending) return;
    setFormError(null);
    startTransition(async () => {
      try {
        const result = await deleteCategory({ orgId, id: category.id });
        if (result.ok) return onDeleted();
        setFormError(
          result.error.fieldErrors?.form?.includes("menu.in_use")
            ? t("menu.category.in_use")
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

  if (category && deleting) {
    const title = t("menu.category.delete.title", { name: category.name });
    return (
      <Modal
        open
        onClose={onClose}
        closeLabel={t("common.close")}
        title={title}
        description={t("menu.category.delete.description")}
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button variant="danger" loading={pending} onClick={remove}>
              {t("menu.category.delete.submit")}
            </Button>
          </>
        }
      >
        {alert || <span className="sr-only">{title}</span>}
      </Modal>
    );
  }

  return (
    <Modal
      open
      dismissOnBackdrop={false}
      onClose={onClose}
      closeLabel={t("common.close")}
      title={t(category ? "menu.category.edit" : "menu.category.add")}
      footer={
        <>
          {category && (
            <Button
              variant="ghost"
              className="mr-auto"
              onClick={() => {
                setFormError(null);
                setDeleting(true);
              }}
            >
              {t("menu.category.delete.submit")}
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" form={FORM_ID} loading={pending}>
            {t("menu.category.save")}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} method="post" noValidate onSubmit={submit} className="flex flex-col gap-4">
        {alert}
        <Field label={t("menu.category.name")} error={errors.name}>
          <Input value={name} autoComplete="off" onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label={t("menu.category.description")} error={errors.description}>
          <Textarea value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <Checkbox
          label={t("menu.category.active")}
          helper={t("menu.category.active_help")}
          checked={isActive}
          onChange={(e) => setActive(e.target.checked)}
        />
      </form>
    </Modal>
  );
}
