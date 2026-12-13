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
  removeMenuItemImage,
  saveCategory,
  saveMenuItem,
  setMenuItemImage,
  setMenuItemArchived,
} from "./actions";

const run = Math.random().toString(36).slice(2, 8);
const email = `it-img-${run}@example.com`;
const password = `it-${run}-Password!`;
let userId = "";
let outsiderId = "";
let orgId = "";
let otherOrgId = "";
let otherItemId = "";
let outsiderClient: ReturnType<typeof createSupabaseClient>;

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const send = (itemId: string, bytes: Uint8Array, type: string) => {
  const f = new FormData();
  f.set("orgId", orgId);
  f.set("id", itemId);
  f.set("image", new File([bytes as BlobPart], "x", { type }));
  return f;
};

describe.skipIf(!enabled)("menu images, end to end (local stack)", () => {
  const admin = enabled
    ? createSupabaseClient(URL_!, SERVICE!, { auth: { persistSession: false } })
    : (null as never);
  const objects = async (prefix: string) =>
    (await admin.storage.from("menu-images").list(prefix)).data?.map((o) => o.name) ?? [];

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

    const org = await createOrganization({ name: "IT Img", slug: `it-img-${run}` });
    if (!org.ok) throw new Error(`createOrganization: ${org.error.code}`);
    orgId = org.data.orgId;

    // An outsider with their own organization and item, to try writing into the first one.
    const outEmail = `it-img-out-${run}@example.com`;
    const out = await admin.auth.admin.createUser({
      email: outEmail,
      password,
      email_confirm: true,
    });
    if (out.error) throw new Error("outsider");
    outsiderId = out.data.user.id;
    outsiderClient = createSupabaseClient(URL_!, ANON!, { auth: { persistSession: false } });
    const s2 = await outsiderClient.auth.signInWithPassword({ email: outEmail, password });
    if (s2.error) throw new Error("outsider sign in");
    const other = await admin
      .from("organizations")
      .insert({ name: "Other", slug: `it-img-other-${run}` })
      .select("id")
      .single();
    if (other.error) throw new Error("other org");
    otherOrgId = other.data.id;
    const cat = await admin
      .from("menu_categories")
      .insert({ org_id: otherOrgId, name: "C" })
      .select("id")
      .single();
    const item = await admin
      .from("menu_items")
      .insert({ org_id: otherOrgId, category_id: cat.data!.id, name: "I", price: 1000 })
      .select("id")
      .single();
    otherItemId = item.data!.id;
  }, 60_000);

  afterAll(async () => {
    vi.unstubAllEnvs();
    for (const id of [orgId, otherOrgId])
      if (id) {
        const list = await admin.storage.from("menu-images").list(id);
        for (const f of list.data ?? []) {
          const inner = await admin.storage.from("menu-images").list(`${id}/${f.name}`);
          await admin.storage
            .from("menu-images")
            .remove((inner.data ?? []).map((o) => `${id}/${f.name}/${o.name}`));
        }
        await admin.from("organizations").delete().eq("id", id);
      }
    for (const id of [userId, outsiderId]) if (id) await admin.auth.admin.deleteUser(id);
  }, 60_000);

  const newItem = async (name: string) => {
    const category = await saveCategory({ orgId, name: `Cat ${name}` });
    if (!category.ok) throw new Error(category.error.code);
    const saved = await saveMenuItem({
      orgId,
      categoryId: category.data.id,
      name,
      price: 1000,
      variants: [{ name: "Regular", price: 1000, isDefault: true }],
    });
    if (!saved.ok) throw new Error(saved.error.code);
    return saved.data.id;
  };
  const pathOf = async (itemId: string) =>
    (await admin.from("menu_items").select("image_path").eq("id", itemId).single()).data
      ?.image_path ?? null;

  it(
    "stores an image, then a replace deletes the old object; remove deletes it too",
    { timeout: 120_000 },
    async () => {
      const item = await newItem("Satay");
      const first = await setMenuItemImage(send(item, PNG, "image/png"));
      if (!first.ok) throw new Error(first.error.code);
      expect(first.data.imagePath).toMatch(new RegExp(`^${orgId}/${item}/[0-9a-f]{32}\\.png$`));
      expect(await pathOf(item)).toBe(first.data.imagePath);
      expect(await objects(`${orgId}/${item}`)).toHaveLength(1);

      const second = await setMenuItemImage(send(item, JPG, "image/jpeg"));
      if (!second.ok) throw new Error(second.error.code);
      expect(await pathOf(item)).toBe(second.data.imagePath);
      const left = await objects(`${orgId}/${item}`);
      expect(left).toEqual([second.data.imagePath.split("/")[2]]);

      // Public read by URL, without a session.
      const url = admin.storage.from("menu-images").getPublicUrl(second.data.imagePath)
        .data.publicUrl;
      expect((await fetch(url)).status).toBe(200);

      expect((await removeMenuItemImage({ orgId, id: item })).ok).toBe(true);
      expect(await pathOf(item)).toBeNull();
      expect(await objects(`${orgId}/${item}`)).toHaveLength(0);
    },
  );

  it(
    "refuses wrong bytes, wrong type and an oversize file, and stores nothing",
    { timeout: 60_000 },
    async () => {
      const item = await newItem("Soto");
      const svg = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'></svg>");
      expect(await setMenuItemImage(send(item, svg, "image/png"))).toMatchObject({
        error: { code: "validation", fieldErrors: { image: ["menu.image.type"] } },
      });
      expect(await setMenuItemImage(send(item, JPG, "image/png"))).toMatchObject({
        error: { code: "validation" },
      });
      expect(await setMenuItemImage(send(item, PNG, "image/svg+xml"))).toMatchObject({
        error: { code: "validation", fieldErrors: { image: ["menu.image.type"] } },
      });
      expect(
        await setMenuItemImage(send(item, new Uint8Array(2_097_153), "image/png")),
      ).toMatchObject({
        error: { code: "validation", fieldErrors: { image: ["menu.image.too_large"] } },
      });
      expect(await objects(`${orgId}/${item}`)).toHaveLength(0);
      expect(await pathOf(item)).toBeNull();
    },
  );

  it("another tenant cannot write, overwrite, list or delete", { timeout: 60_000 }, async () => {
    const item = await newItem("Rendang");
    const mine = await setMenuItemImage(send(item, PNG, "image/png"));
    if (!mine.ok) throw new Error(mine.error.code);
    const bucket = outsiderClient.storage.from("menu-images");

    const write = await bucket.upload(`${orgId}/${item}/evil.png`, PNG, {
      contentType: "image/png",
    });
    expect(write.error).not.toBeNull();
    const overwrite = await bucket.upload(mine.data.imagePath, JPG, {
      contentType: "image/png",
      upsert: true,
    });
    expect(overwrite.error).not.toBeNull();
    // Delete answers without an error but removes nothing the policies hide.
    await bucket.remove([mine.data.imagePath]);
    expect(await objects(`${orgId}/${item}`)).toHaveLength(1);
    expect((await bucket.list(`${orgId}/${item}`)).data ?? []).toHaveLength(0);

    // The outsider's own org: their item, but they hold no menu.manage there through a member row.
    const viaAction = await setMenuItemImage(send(otherItemId, PNG, "image/png"));
    expect(viaAction).toMatchObject({ ok: false });
    expect(await objects(`${otherOrgId}/${otherItemId}`)).toHaveLength(0);
  });

  it(
    "removes images of items archived over 30 days ago on the next image write",
    { timeout: 60_000 },
    async () => {
      const old = await newItem("Old");
      const img = await setMenuItemImage(send(old, PNG, "image/png"));
      if (!img.ok) throw new Error(img.error.code);
      expect((await setMenuItemArchived({ orgId, id: old, archived: true })).ok).toBe(true);
      // Archived recently: the image stays through a write.
      const other = await newItem("Other");
      await setMenuItemImage(send(other, PNG, "image/png"));
      expect(await objects(`${orgId}/${old}`)).toHaveLength(1);

      await admin
        .from("menu_items")
        .update({ archived_at: new Date(Date.now() - 31 * 86_400_000).toISOString() })
        .eq("id", old);
      await removeMenuItemImage({ orgId, id: other });
      expect(await objects(`${orgId}/${old}`)).toHaveLength(0);
      expect(await pathOf(old)).toBeNull();
    },
  );
});
