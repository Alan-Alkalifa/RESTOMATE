import { fail } from "../../auth/result";

/**
 * A database error from the menu's functions or tables as an action result: a stable code and
 * message keys, never the database's text. The keys are for REYKI's en and id message files
 * (listed in docs/contracts/menu.md).
 */
type DbError = { code?: unknown; message?: unknown } | null | undefined;

export function menuErrorResult(error: DbError): ReturnType<typeof fail> {
  const code = typeof error?.code === "string" ? error.code : "";
  const message = typeof error?.message === "string" ? error.message : "";

  // No SQLSTATE: the request never got an answer from the database (network, timeout, abort).
  if (code === "") return fail("unavailable");
  if (code === "28000" || message === "UNAUTHENTICATED") return fail("unauthenticated");

  switch (message) {
    case "FORBIDDEN":
      return fail("forbidden");
    case "NAME_INVALID":
      return fail("validation", { name: ["menu.name.invalid"] });
    case "PRICE_INVALID":
      return fail("validation", { priceOverride: ["menu.price.invalid"] });
    case "VARIANTS_INVALID":
      return fail("validation", { variants: ["menu.variants.invalid"] });
    case "GROUPS_INVALID":
      return fail("validation", { groupIds: ["menu.groups.invalid"] });
    case "MODIFIERS_INVALID":
      return fail("validation", { modifiers: ["menu.modifiers.invalid"] });
    case "REORDER_INVALID":
      return fail("validation", { ids: ["menu.reorder.invalid"] });
    case "CATEGORY_NOT_FOUND":
      return fail("validation", { categoryId: ["menu.category.not_found"] });
    case "GROUP_NOT_FOUND":
      return fail("not_found", { form: ["menu.group.not_found"] });
    case "ITEM_NOT_FOUND":
      return fail("not_found", { form: ["menu.item.not_found"] });
    case "VARIANT_NOT_FOUND":
      return fail("not_found", { form: ["menu.variant.not_found"] });
    case "MODIFIER_NOT_FOUND":
      return fail("not_found", { form: ["menu.modifier.not_found"] });
    case "IMAGE_PATH_INVALID":
      return fail("validation", { image: ["menu.image.invalid"] });
    case "LOCATION_NOT_FOUND":
      return fail("not_found", { form: ["menu.location.not_found"] });
  }
  if (code === "23514") {
    if (message.includes("modifier_groups_"))
      return fail("validation", { maxSelect: ["menu.group.bounds_invalid"] });
    return fail("validation", { form: ["menu.field.invalid"] });
  }
  if (code === "22001" || code === "22003" || code === "22P02")
    return fail("validation", { form: ["menu.field.invalid"] });
  // A row that something still points at (a category with items, a group in use).
  if (code === "23503") return fail("conflict", { form: ["menu.in_use"] });
  if (code === "23505") return fail("conflict", { form: ["menu.duplicate"] });
  if (code === "57014") return fail("unavailable"); // statement timeout
  return fail("unknown");
}
