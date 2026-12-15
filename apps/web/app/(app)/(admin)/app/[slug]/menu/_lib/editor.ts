import { MENU_IMAGE_MAX_BYTES, MENU_IMAGE_TYPES } from "@/lib/actions/menu/limits";
import type { MenuItem } from "@/lib/actions/menu/read";

/** What the form holds: text as typed, so a failed save gives it back unchanged. */
export type VariantDraft = {
  /** For React and focus; a new variant has no `id` yet. */
  key: string;
  id?: string;
  name: string;
  price: string;
  isDefault: boolean;
};

export type ItemDraft = {
  categoryId: string;
  name: string;
  description: string;
  price: string;
  customTax: boolean;
  /** Percent, as typed: "11" or "11,5". */
  taxPercent: string;
  dietaryTags: string[];
  isPublished: boolean;
  variants: VariantDraft[];
  groupIds: string[];
};

export function draftOf(item: MenuItem | null, categoryId: string): ItemDraft {
  return {
    categoryId: item?.categoryId ?? categoryId,
    name: item?.name ?? "",
    description: item?.description ?? "",
    price: item ? String(item.price) : "",
    customTax: item?.taxBps != null,
    taxPercent: item?.taxBps != null ? String(item.taxBps / 100) : "",
    dietaryTags: item?.dietaryTags ?? [],
    isPublished: item?.isPublished ?? false,
    variants: (item?.variants ?? []).map((v) => ({
      key: v.id,
      id: v.id,
      name: v.name,
      price: String(v.price),
      isDefault: v.isDefault,
    })),
    groupIds: item?.groupIds ?? [],
  };
}

/** Only digits: prices are whole rupiah. */
export const digits = (text: string) => text.replace(/\D/g, "");

/** An empty price is missing, not zero: `NaN` fails the shared schema, `""` would coerce to 0. */
const amount = (text: string) => (text === "" ? Number.NaN : Number(text));

/** "11" or "11,5" percent as basis points; `NaN` when it isn't a percentage with up to 2 decimals. */
export function percentToBps(text: string): number {
  const match = /^\s*(\d{1,3})(?:[.,](\d{1,2}))?\s*$/.exec(text);
  if (!match) return Number.NaN;
  return Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
}

/** The `saveMenuItem` input. Strict: no field beyond the shared schema's. */
export function payloadOf(orgId: string, id: string | undefined, draft: ItemDraft) {
  return {
    orgId,
    ...(id ? { id } : {}),
    categoryId: draft.categoryId,
    name: draft.name,
    description: draft.description,
    price: amount(draft.price),
    taxBps: draft.customTax ? percentToBps(draft.taxPercent) : null,
    dietaryTags: draft.dietaryTags,
    isPublished: draft.isPublished,
    variants: draft.variants.map((v) => ({
      ...(v.id ? { id: v.id } : {}),
      name: v.name,
      price: amount(v.price),
      isDefault: v.isDefault,
    })),
    groupIds: draft.groupIds,
  };
}

/** The message key that refuses an image before it is sent, or `null`. The server checks again. */
export function imageProblem(file: File): "menu.image.type" | "menu.image.too_large" | null {
  if (!(MENU_IMAGE_TYPES as readonly string[]).includes(file.type)) return "menu.image.type";
  return file.size > MENU_IMAGE_MAX_BYTES ? "menu.image.too_large" : null;
}

/** Which sentence explains a group's bounds, or `null` when they don't make a rule. */
export function choiceRule(
  min: number,
  max: number,
): { key: string; values: Record<string, number> } | null {
  if (!Number.isInteger(min) || !Number.isInteger(max) || min < 0 || max < 1 || max < min) {
    return null;
  }
  if (min === max) return { key: "menu.group.rule.exactly", values: { count: min } };
  if (min === 0) return { key: "menu.group.rule.up_to", values: { count: max } };
  return { key: "menu.group.rule.between", values: { min, max } };
}

/** First message key per field path (`name`, `variants.0.price`) of a failed parse. */
export function issuesByPath(issues: { path: PropertyKey[]; message: string }[]) {
  const out: Record<string, string> = {};
  for (const issue of issues) out[issue.path.join(".")] ??= issue.message;
  return out;
}
