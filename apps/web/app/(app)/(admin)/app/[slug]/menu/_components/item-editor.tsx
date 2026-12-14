"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition, type FormEvent } from "react";
import { formatMoney } from "@/components/i18n/format";
import { useI18n } from "@/components/i18n/provider";
import { errorMessageKey, fieldMessageKey } from "@/components/shell/action-error";
import { Button, IconButton } from "@/components/ui/button";
import { buttonClasses } from "@/components/ui/button-variants";
import { Card } from "@/components/ui/card";
import { Checkbox, Field, Input, Radio, Select, Textarea } from "@/components/ui/field";
import { Icon } from "@/components/ui/icons";
import { removeMenuItemImage, saveMenuItem, setMenuItemImage } from "@/lib/actions/menu/actions";
import { DIETARY_TAGS, MENU_IMAGE_TYPES } from "@/lib/actions/menu/limits";
import type { MenuCategory, MenuGroup, MenuItem } from "@/lib/actions/menu/read";
import { saveItemSchema } from "@/lib/actions/menu/schemas";
import { moveItem } from "../../venue/_lib/order";
import {
  choiceRule,
  digits,
  draftOf,
  imageProblem,
  issuesByPath,
  payloadOf,
  type ItemDraft,
  type VariantDraft,
} from "../_lib/editor";
import { GroupDialog } from "./group-dialog";

export type ItemEditorProps = {
  slug: string;
  orgId: string;
  /** `null` creates a new item. */
  item: MenuItem | null;
  /** The category a new item starts in. */
  categoryId: string;
  categories: MenuCategory[];
  groups: MenuGroup[];
  /** By group id: how many saved items have it. */
  groupUsage: Record<string, number>;
  imageUrl: string | null;
};

export function ItemEditor({
  slug,
  orgId,
  item,
  categoryId,
  categories,
  groups,
  groupUsage,
  imageUrl,
}: ItemEditorProps) {
  const { t, number } = useI18n();
  const router = useRouter();
  const listHref = `/app/${encodeURIComponent(slug)}/menu`;
  const archived = Boolean(item?.archivedAt);

  const [draft, setDraft] = useState<ItemDraft>(() => draftOf(item, categoryId));
  // Kept once the item is saved, so a retry after a failed image upload updates it.
  const [savedId, setSavedId] = useState(item?.id);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [removeImage, setRemoveImage] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [created, setCreated] = useState<MenuGroup[]>([]);
  // The group open in the dialog; `"new"` creates one.
  const [groupDialog, setGroupDialog] = useState<MenuGroup | "new" | null>(null);
  const [deleted, setDeleted] = useState<string[]>([]);
  const [attach, setAttach] = useState("");
  const [nextKey, setNextKey] = useState(1);

  const allGroups = [
    ...groups,
    ...created.filter((c) => !groups.some((g) => g.id === c.id)),
  ].filter((g) => !deleted.includes(g.id));
  const attached = draft.groupIds.flatMap((id) => allGroups.find((g) => g.id === id) ?? []);
  const unattached = allGroups.filter((g) => !draft.groupIds.includes(g.id));
  const shownImage = preview ?? (removeImage ? null : imageUrl);
  const error = (path: string) => (errors[path] ? t(errors[path]) : undefined);

  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview],
  );
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function set(change: Partial<ItemDraft>) {
    setDirty(true);
    setDraft((d) => ({ ...d, ...change }));
  }
  const setVariant = (key: string, change: Partial<VariantDraft>) =>
    set({ variants: draft.variants.map((v) => (v.key === key ? { ...v, ...change } : v)) });

  function chooseImage(chosen: File | undefined) {
    if (!chosen) return;
    const problem = imageProblem(chosen);
    setErrors((current) => {
      const next = { ...current };
      if (problem) next.image = problem;
      else delete next.image;
      return next;
    });
    // A refused file leaves the previous choice in place.
    if (problem) return;
    setFile(chosen);
    setPreview(URL.createObjectURL(chosen));
    setRemoveImage(false);
    setDirty(true);
  }

  function clearImage() {
    setFile(null);
    setPreview(null);
    setRemoveImage(Boolean(imageUrl));
    setDirty(true);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    const input = payloadOf(orgId, savedId, draft);
    const parsed = saveItemSchema.safeParse(input);
    if (!parsed.success) {
      setErrors(issuesByPath(parsed.error.issues));
      setFailure(t("error.validation"));
      return;
    }
    setErrors({});
    setFailure(null);
    startTransition(async () => {
      let id = savedId;
      try {
        const result = await saveMenuItem(input);
        if (!result.ok) {
          const fields = ["name", "categoryId", "price", "taxBps", "variants", "groupIds"];
          setErrors(
            Object.fromEntries(
              fields.flatMap((f) => {
                const key = fieldMessageKey(result.error, f);
                return key ? [[f, key]] : [];
              }),
            ),
          );
          setFailure(t(errorMessageKey(result.error)));
          return;
        }
        id = result.data.id;
        setSavedId(id);

        // The picture is a second call (menu.md §6): the item above is already saved.
        let image = null;
        if (file) {
          const data = new FormData();
          data.set("orgId", orgId);
          data.set("id", id);
          data.set("image", file);
          image = await setMenuItemImage(data);
        } else if (removeImage) {
          image = await removeMenuItemImage({ orgId, id });
        }
        if (image && !image.ok) {
          const key = errorMessageKey(image.error);
          setErrors({ image: key });
          setFailure(`${t("menu.editor.image_failed")} ${t(key)}`);
          return;
        }
        setDirty(false);
        router.push(listHref);
      } catch {
        // Offline, or the request never got through: everything typed stays.
        setFailure(
          id && id !== savedId
            ? `${t("menu.editor.image_failed")} ${t("error.unavailable")}`
            : t("menu.editor.not_saved"),
        );
      }
    });
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <header className="flex flex-col gap-2">
        <Link
          href={listHref}
          className="inline-flex min-h-11 items-center text-body-sm font-medium"
        >
          {t("menu.editor.back")}
        </Link>
        <h1 className="text-h1 text-text">
          {t(item ? "menu.editor.title_edit" : "menu.editor.title_new")}
        </h1>
        {archived && (
          <p className="rounded-md bg-warning-50 p-3 text-body-sm text-warning-700">
            {t("menu.editor.archived")}
          </p>
        )}
      </header>

      <form method="post" noValidate onSubmit={submit} className="flex flex-col gap-6">
        <Card className="flex flex-col gap-4">
          <Field label={t("menu.editor.name")} error={error("name")}>
            <Input
              value={draft.name}
              autoComplete="off"
              onChange={(e) => set({ name: e.target.value })}
            />
          </Field>
          <Field label={t("menu.editor.description")} error={error("description")}>
            <Textarea
              value={draft.description}
              onChange={(e) => set({ description: e.target.value })}
            />
          </Field>
          <Field label={t("menu.editor.category")} error={error("categoryId")}>
            <Select value={draft.categoryId} onChange={(e) => set({ categoryId: e.target.value })}>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label={t("menu.editor.price")}
            error={error("price")}
            helper={
              draft.variants.length
                ? t("menu.editor.price_replaced")
                : draft.price
                  ? formatMoney(Number(draft.price))
                  : undefined
            }
          >
            <Input
              numeric
              prefix="Rp"
              inputMode="numeric"
              value={draft.price}
              onChange={(e) => set({ price: digits(e.target.value) })}
            />
          </Field>
          <fieldset className="flex flex-col">
            <legend className="text-body-sm font-medium text-text">{t("menu.editor.tax")}</legend>
            <Radio
              name="tax"
              label={t("menu.editor.tax_default")}
              checked={!draft.customTax}
              onChange={() => set({ customTax: false })}
            />
            <Radio
              name="tax"
              label={t("menu.editor.tax_custom")}
              checked={draft.customTax}
              onChange={() => set({ customTax: true })}
            />
            {draft.customTax && (
              <div className="w-40">
                <Field label={t("menu.editor.tax_rate")} error={error("taxBps")}>
                  <Input
                    numeric
                    suffix="%"
                    inputMode="decimal"
                    value={draft.taxPercent}
                    onChange={(e) => set({ taxPercent: e.target.value })}
                  />
                </Field>
              </div>
            )}
          </fieldset>
          <fieldset>
            <legend className="text-body-sm font-medium text-text">{t("menu.editor.tags")}</legend>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(12rem,1fr))] gap-x-4">
              {DIETARY_TAGS.map((tag) => (
                <Checkbox
                  key={tag}
                  label={t(`menu.tag.${tag}`)}
                  checked={draft.dietaryTags.includes(tag)}
                  onChange={(e) =>
                    set({
                      dietaryTags: e.target.checked
                        ? [...draft.dietaryTags, tag]
                        : draft.dietaryTags.filter((x) => x !== tag),
                    })
                  }
                />
              ))}
            </div>
          </fieldset>
        </Card>

        <Card className="flex flex-col gap-3">
          <h2 className="text-h3 text-text">{t("menu.editor.image")}</h2>
          {shownImage ? (
            // A local preview or a public Storage URL; the image optimizer is not configured for it.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={shownImage}
              alt={t("menu.editor.image_preview")}
              className="size-40 rounded-lg object-cover"
            />
          ) : null}
          <Field
            label={t("menu.editor.image_choose")}
            helper={t("menu.editor.image_help")}
            error={error("image")}
          >
            <Input
              type="file"
              accept={MENU_IMAGE_TYPES.join(",")}
              className="h-auto py-2"
              onChange={(e) => chooseImage(e.target.files?.[0])}
            />
          </Field>
          {file && <p className="text-body-sm text-text-secondary">{file.name}</p>}
          {shownImage && (
            <Button variant="ghost" className="self-start" onClick={clearImage}>
              {t("menu.editor.image_remove")}
            </Button>
          )}
        </Card>

        <Card className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <h2 className="text-h3 text-text">{t("menu.editor.variants")}</h2>
            <p className="text-body-sm text-text-secondary">{t("menu.editor.variants_help")}</p>
          </div>
          {error("variants") && (
            <p role="alert" className="text-body-sm text-danger-700">
              {error("variants")}
            </p>
          )}
          <ul className="flex flex-col gap-3">
            {draft.variants.map((variant, index) => {
              const n = number(index + 1);
              const move = (by: -1 | 1) =>
                set({ variants: moveItem(draft.variants, index, index + by) });
              return (
                <li
                  key={variant.key}
                  className="flex flex-wrap items-start gap-3 rounded-md border border-border p-3"
                >
                  <div className="min-w-40 flex-1">
                    <Field
                      label={t("menu.editor.variant_name", { number: n })}
                      error={error(`variants.${index}.name`)}
                    >
                      <Input
                        value={variant.name}
                        autoComplete="off"
                        onChange={(e) => setVariant(variant.key, { name: e.target.value })}
                      />
                    </Field>
                  </div>
                  <div className="w-40">
                    <Field
                      label={t("menu.editor.variant_price", { number: n })}
                      error={error(`variants.${index}.price`)}
                    >
                      <Input
                        numeric
                        prefix="Rp"
                        inputMode="numeric"
                        value={variant.price}
                        onChange={(e) => setVariant(variant.key, { price: digits(e.target.value) })}
                      />
                    </Field>
                  </div>
                  <Radio
                    name="default-variant"
                    label={t("menu.editor.variant_default")}
                    checked={variant.isDefault}
                    onChange={() =>
                      set({
                        variants: draft.variants.map((v) => ({
                          ...v,
                          isDefault: v.key === variant.key,
                        })),
                      })
                    }
                  />
                  <div className="flex gap-1">
                    <IconButton
                      label={t("menu.editor.variant_up", { number: n })}
                      icon={<Icon name="chevronUp" />}
                      disabled={index === 0}
                      onClick={() => move(-1)}
                    />
                    <IconButton
                      label={t("menu.editor.variant_down", { number: n })}
                      icon={<Icon name="chevronDown" />}
                      disabled={index === draft.variants.length - 1}
                      onClick={() => move(1)}
                    />
                    <IconButton
                      label={t("menu.editor.variant_remove", { number: n })}
                      icon={<Icon name="close" />}
                      onClick={() =>
                        set({ variants: draft.variants.filter((v) => v.key !== variant.key) })
                      }
                    />
                  </div>
                </li>
              );
            })}
          </ul>
          <Button
            variant="outline"
            className="self-start"
            onClick={() => {
              setNextKey((k) => k + 1);
              set({
                variants: [
                  ...draft.variants,
                  {
                    key: `new-${nextKey}`,
                    name: "",
                    price: "",
                    isDefault: draft.variants.length === 0,
                  },
                ],
              });
            }}
          >
            {t("menu.editor.variant_add")}
          </Button>
        </Card>

        <Card className="flex flex-col gap-3">
          <h2 className="text-h3 text-text">{t("menu.editor.groups")}</h2>
          {error("groupIds") && (
            <p role="alert" className="text-body-sm text-danger-700">
              {error("groupIds")}
            </p>
          )}
          {attached.length === 0 && (
            <p className="text-body-sm text-text-secondary">{t("menu.editor.groups_none")}</p>
          )}
          <ul className="flex flex-col gap-2">
            {attached.map((group, index) => {
              const rule = choiceRule(group.minSelect, group.maxSelect);
              const move = (by: -1 | 1) =>
                set({ groupIds: moveItem(draft.groupIds, index, index + by) });
              return (
                <li
                  key={group.id}
                  className="flex flex-wrap items-center gap-3 rounded-md border border-border p-3"
                >
                  <div className="min-w-48 flex-1">
                    <p className="font-medium break-words text-text">{group.name}</p>
                    <p className="text-body-sm break-words text-text-secondary">
                      {rule &&
                        t(
                          rule.key,
                          Object.fromEntries(
                            Object.entries(rule.values).map(([k, v]) => [k, number(v)]),
                          ),
                        )}
                      {group.modifiers.length > 0 &&
                        ` · ${group.modifiers.map((m) => m.name).join(", ")}`}
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    aria-label={t("menu.editor.group_edit_label", { name: group.name })}
                    onClick={() => setGroupDialog(group)}
                  >
                    {t("menu.editor.group_edit")}
                  </Button>
                  <IconButton
                    label={t("menu.editor.group_up", { name: group.name })}
                    icon={<Icon name="chevronUp" />}
                    disabled={index === 0}
                    onClick={() => move(-1)}
                  />
                  <IconButton
                    label={t("menu.editor.group_down", { name: group.name })}
                    icon={<Icon name="chevronDown" />}
                    disabled={index === attached.length - 1}
                    onClick={() => move(1)}
                  />
                  <Button
                    variant="ghost"
                    aria-label={t("menu.editor.group_detach_label", { name: group.name })}
                    onClick={() =>
                      set({ groupIds: draft.groupIds.filter((id) => id !== group.id) })
                    }
                  >
                    {t("menu.editor.group_detach")}
                  </Button>
                </li>
              );
            })}
          </ul>
          <div className="flex flex-wrap items-end gap-3">
            {unattached.length > 0 && (
              <>
                <div className="min-w-52 flex-1">
                  <Field label={t("menu.editor.group_existing")}>
                    <Select value={attach} onChange={(e) => setAttach(e.target.value)}>
                      <option value="">{t("menu.editor.group_choose")}</option>
                      {unattached.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
                <Button
                  variant="outline"
                  disabled={!attach}
                  onClick={() => {
                    set({ groupIds: [...draft.groupIds, attach] });
                    setAttach("");
                  }}
                >
                  {t("menu.editor.group_attach")}
                </Button>
                {/* A group no item has any more is edited, or deleted, from here. */}
                <Button
                  variant="ghost"
                  disabled={!attach}
                  onClick={() => setGroupDialog(unattached.find((g) => g.id === attach) ?? null)}
                >
                  {t("menu.editor.group_edit_chosen")}
                </Button>
              </>
            )}
            <Button variant="outline" onClick={() => setGroupDialog("new")}>
              {t("menu.group.new")}
            </Button>
          </div>
        </Card>

        <Card>
          <Checkbox
            label={t("menu.editor.published")}
            helper={t("menu.editor.published_help")}
            checked={draft.isPublished}
            disabled={archived}
            onChange={(e) => set({ isPublished: e.target.checked })}
          />
        </Card>

        {failure && (
          <p role="alert" className="rounded-md bg-danger-50 p-3 text-body-sm text-danger-700">
            {failure}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-3">
          <Link href={listHref} className={buttonClasses({ variant: "ghost" })}>
            {t("common.cancel")}
          </Link>
          <Button type="submit" loading={pending}>
            {t("menu.editor.save")}
          </Button>
        </div>
      </form>

      {groupDialog && (
        <GroupDialog
          orgId={orgId}
          group={groupDialog === "new" ? null : groupDialog}
          usedBy={groupDialog === "new" ? 0 : (groupUsage[groupDialog.id] ?? 0)}
          onClose={() => setGroupDialog(null)}
          onSaved={(group) => {
            if (groupDialog === "new") {
              setCreated((all) => [...all, group]);
              set({ groupIds: [...draft.groupIds, group.id] });
            } else {
              // The new names and modifier ids come from the server.
              router.refresh();
            }
            setGroupDialog(null);
          }}
          onDeleted={() => {
            if (groupDialog === "new") return;
            const { id } = groupDialog;
            setDeleted((all) => [...all, id]);
            if (draft.groupIds.includes(id)) {
              set({ groupIds: draft.groupIds.filter((x) => x !== id) });
            }
            setAttach("");
            setGroupDialog(null);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}
