// End to end against the local Supabase stack (`pnpm db:start`): the real actions, database
// functions, RLS and access layer. Skipped unless RESTOMATE_IT_SUPABASE_URL, RESTOMATE_IT_ANON_KEY
// and RESTOMATE_IT_SERVICE_ROLE_KEY are set (from `supabase status -o json`). Only Next's request
// APIs are stubbed: the signed-in user's session is the cookie.
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const URL_ = process.env.RESTOMATE_IT_SUPABASE_URL;
const ANON = process.env.RESTOMATE_IT_ANON_KEY;
const SERVICE = process.env.RESTOMATE_IT_SERVICE_ROLE_KEY;
const enabled = Boolean(URL_ && ANON && SERVICE);

vi.mock("server-only", () => ({}));
const updated: string[] = [];
vi.mock("next/cache", () => ({
  cacheLife: vi.fn(),
  cacheTag: vi.fn(),
  updateTag: (tag: string) => updated.push(tag),
}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string) => jar.set(name, value),
  }),
}));

import { createOrganization } from "../organization/actions";
import {
  reorderMenu,
  saveCategory,
  saveMenuItem,
  saveModifierGroup,
  setMenuItemArchived,
  setMenuOverride,
  setMenuSoldOut,
} from "./actions";
import { getLocationMenu, getMenu } from "./read";

const run = Math.random().toString(36).slice(2, 8);
const email = `it-menu-${run}@example.com`;
const password = `it-${run}-Password!`;
let userId = "";
let orgId = "";
let otherOrgId = "";
let locationId = "";

describe.skipIf(!enabled)("menu actions, end to end (local stack)", () => {
  const admin = enabled
    ? createSupabaseClient(URL_!, SERVICE!, { auth: { persistSession: false } })
    : (null as never);

  beforeAll(async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", URL_!);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", ANON!);
    vi.stubEnv("ARCJET_KEY", "");

    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (created.error) throw new Error(`createUser: ${created.error.code}`);
    userId = created.data.user.id;
    const anon = createSupabaseClient(URL_!, ANON!, { auth: { persistSession: false } });
    const signIn = await anon.auth.signInWithPassword({ email, password });
    if (signIn.error) throw new Error(`signIn: ${signIn.error.code}`);
    const ref = new URL(URL_!).hostname.split(".")[0];
    jar.set(`sb-${ref}-auth-token`, JSON.stringify(signIn.data.session));

    const org = await createOrganization({ name: "IT Menu", slug: `it-menu-${run}` });
    if (!org.ok) throw new Error(`createOrganization: ${org.error.code}`);
    orgId = org.data.orgId;

    // createOrganization made the first location.
    const location = await admin.from("locations").select("id").eq("org_id", orgId).single();
    if (location.error) throw new Error("location");
    locationId = location.data.id;

    // Another organization's category, for the cross-tenant check.
    const other = await admin
      .from("organizations")
      .insert({ name: "Other", slug: `it-menu-other-${run}` })
      .select("id")
      .single();
    if (other.error) throw new Error("other org");
    otherOrgId = other.data.id;
  }, 60_000);

  afterAll(async () => {
    vi.unstubAllEnvs();
    for (const id of [orgId, otherOrgId])
      if (id) await admin.from("organizations").delete().eq("id", id);
    if (userId) await admin.auth.admin.deleteUser(userId);
  }, 60_000);

  const menu = async () => {
    const result = await getMenu({ orgId });
    if (!result.ok) throw new Error(result.error.code);
    return result.data;
  };

  it(
    "saves an item with its variants and groups, and a failed save leaves nothing half written",
    { timeout: 120_000 },
    async () => {
      const category = await saveCategory({ orgId, name: "Mains" });
      if (!category.ok) throw new Error(category.error.code);
      const group = await saveModifierGroup({
        orgId,
        name: "Spice",
        minSelect: 1,
        maxSelect: 1,
        modifiers: [{ name: "Mild" }, { name: "Hot", priceDelta: 1000 }],
      });
      if (!group.ok) throw new Error(group.error.code);

      const saved = await saveMenuItem({
        orgId,
        categoryId: category.data.id,
        name: "Nasi Goreng",
        price: 25000,
        dietaryTags: ["halal"],
        isPublished: true,
        variants: [
          { name: "Regular", price: 25000, isDefault: true },
          { name: "Large", price: 32000 },
        ],
        groupIds: [group.data.id],
      });
      if (!saved.ok) throw new Error(saved.error.code);
      const itemId = saved.data.id;
      expect(updated).toContain(`org:${orgId}:menu`);

      const before = (await menu()).items.find((i) => i.id === itemId)!;
      expect(before.variants.map((v) => v.name)).toEqual(["Regular", "Large"]);
      expect(before.groupIds).toEqual([group.data.id]);

      // The edit gets as far as removing a variant and renaming the item, then names a variant
      // that is not this item's. Everything must roll back.
      updated.length = 0;
      const failed = await saveMenuItem({
        orgId,
        id: itemId,
        categoryId: category.data.id,
        name: "Changed",
        price: 1,
        variants: [
          { name: "Only", price: 1, isDefault: true },
          { id: "00000000-0000-4000-8000-00000000dead", name: "Ghost", price: 1 },
        ],
        groupIds: [],
      });
      expect(failed).toMatchObject({ ok: false, error: { code: "not_found" } });
      expect(updated).toEqual([]);
      const after = (await menu()).items.find((i) => i.id === itemId)!;
      expect(after).toEqual(before);

      // A category from another organization is refused the same way.
      const foreign = await admin
        .from("menu_categories")
        .insert({ org_id: otherOrgId, name: "Theirs" })
        .select("id")
        .single();
      if (foreign.error) throw new Error("foreign category");
      expect(
        await saveMenuItem({ orgId, categoryId: foreign.data.id, name: "x", price: 1 }),
      ).toMatchObject({ ok: false, error: { code: "validation" } });
      expect((await menu()).items).toHaveLength(1);

      // Reorder, then archive: the rows stay.
      const second = await saveMenuItem({
        orgId,
        categoryId: category.data.id,
        name: "Mie Goreng",
        price: 24000,
      });
      if (!second.ok) throw new Error(second.error.code);
      expect(
        await reorderMenu({ orgId, kind: "items", ids: [second.data.id, itemId] }),
      ).toMatchObject({ ok: true });
      expect((await menu()).items.map((i) => i.id)).toEqual([second.data.id, itemId]);
      expect(
        await reorderMenu({
          orgId,
          kind: "items",
          ids: [itemId, "00000000-0000-4000-8000-00000000dead"],
        }),
      ).toMatchObject({ ok: false, error: { code: "validation" } });
      expect((await menu()).items.map((i) => i.id)).toEqual([second.data.id, itemId]);

      expect(await setMenuItemArchived({ orgId, id: itemId, archived: true })).toMatchObject({
        ok: true,
      });
      const archived = (await menu()).items.find((i) => i.id === itemId)!;
      expect(archived.archivedAt).not.toBeNull();
      expect(archived.isPublished).toBe(false);
      expect(archived.variants).toHaveLength(2);
      expect(archived.groupIds).toEqual([group.data.id]);
    },
  );

  it("overrides a price and marks sold out at a location", { timeout: 60_000 }, async () => {
    const items = (await menu()).items;
    const item = items[0]!;
    expect(
      await setMenuOverride({ orgId, locationId, itemId: item.id, priceOverride: 27500 }),
    ).toMatchObject({ ok: true });
    expect(updated).toContain(`location:${locationId}:menu-overrides`);

    const read = async () => {
      const result = await getLocationMenu({ orgId, locationId });
      if (!result.ok) throw new Error(result.error.code);
      return result.data.items.find((i) => i.itemId === item.id)!;
    };
    expect(await read()).toMatchObject({ price: 27500, priceOverridden: true, isSoldOut: false });

    expect(await setMenuSoldOut({ orgId, locationId, itemId: item.id })).toMatchObject({
      ok: true,
    });
    expect(await read()).toMatchObject({ isSoldOut: true });
    expect(
      await setMenuSoldOut({ orgId, locationId, itemId: item.id, soldOut: false }),
    ).toMatchObject({ ok: true });
    expect(await read()).toMatchObject({ isSoldOut: false });

    // Clearing the price inherits the base again.
    expect(
      await setMenuOverride({ orgId, locationId, itemId: item.id, priceOverride: "" }),
    ).toMatchObject({ ok: true });
    expect(await read()).toMatchObject({ price: item.price, priceOverridden: false });

    // Hidden here is reported apart from the other reasons for being unavailable (this item was
    // archived above).
    expect(await read()).toMatchObject({ isHidden: false, isAvailable: false });
    expect(
      await setMenuOverride({ orgId, locationId, itemId: item.id, isAvailable: false }),
    ).toMatchObject({ ok: true });
    expect(await read()).toMatchObject({ isHidden: true, isAvailable: false });
  });
});
