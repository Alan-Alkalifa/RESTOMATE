import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const updated: string[] = [];
vi.mock("next/cache", () => ({
  cacheLife: vi.fn(),
  cacheTag: vi.fn(),
  updateTag: (tag: string) => updated.push(tag),
}));

const ORG = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ITEM = "11000000-0000-4000-8000-000000000001";
const OLD = `${ORG}/${ITEM}/old.png`;

const world = {
  permissions: new Set<string>(["menu.manage"]),
  uploads: [] as { path: string; type: string; upsert: boolean }[],
  removed: [] as string[][],
  rpcs: [] as { name: string; args: Record<string, unknown> }[],
  uploadError: null as { message: string } | null,
  rpcAnswers: {} as Record<
    string,
    { data: unknown; error: { code?: string; message?: string } | null }
  >,
};

vi.mock("../../auth", async (original) => ({
  ...(await original<typeof import("../../auth")>()),
  getOrgContext: async () => ({
    ok: true,
    ctx: {
      user: { id: "u1" },
      org: { id: ORG, slug: "x", name: "X" },
      member: { id: "m1", roleId: "r1", roleKey: "owner", roleName: "Owner" },
      permissions: world.permissions,
      package: null,
    },
  }),
}));

vi.mock("../../supabase/server", () => ({
  createClient: async () => ({
    storage: {
      from: (bucket: string) => {
        expect(bucket).toBe("menu-images");
        return {
          upload: async (
            path: string,
            _b: unknown,
            o: { contentType: string; upsert: boolean },
          ) => {
            world.uploads.push({ path, type: o.contentType, upsert: o.upsert });
            return { error: world.uploadError };
          },
          remove: async (paths: string[]) => {
            world.removed.push(paths);
            return { error: null };
          },
        };
      },
    },
    rpc: async (name: string, args: Record<string, unknown>) => {
      world.rpcs.push({ name, args });
      return world.rpcAnswers[name] ?? { data: null, error: null };
    },
  }),
}));

import { removeMenuItemImage, setMenuItemImage } from "./actions";

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0];
const JPG = [0xff, 0xd8, 0xff, 0xe0, 0, 0];
const file = (bytes: number[], type: string) => new File([new Uint8Array(bytes)], "x", { type });
const send = (image: Blob | undefined, extra: Record<string, string> = {}) => {
  const f = new FormData();
  f.set("orgId", ORG);
  f.set("id", ITEM);
  if (image) f.set("image", image);
  for (const [k, v] of Object.entries(extra)) f.set(k, v);
  return f;
};

beforeEach(() => {
  world.permissions = new Set(["menu.manage"]);
  world.uploads = [];
  world.removed = [];
  world.rpcs = [];
  world.uploadError = null;
  world.rpcAnswers = {};
  updated.length = 0;
});

describe("setMenuItemImage", () => {
  it("uploads under <org>/<item>/<random>.<ext>, points the item at it, deletes the old object", async () => {
    world.rpcAnswers.set_menu_item_image = { data: OLD, error: null };
    const r = await setMenuItemImage(send(file(PNG, "image/png")));
    expect(r.ok).toBe(true);
    expect(world.uploads).toHaveLength(1);
    expect(world.uploads[0].path).toMatch(new RegExp(`^${ORG}/${ITEM}/[0-9a-f]{32}\\.png$`));
    expect(world.uploads[0]).toMatchObject({ type: "image/png", upsert: false });
    expect(world.rpcs[0]).toEqual({
      name: "set_menu_item_image",
      args: { p_org_id: ORG, p_item_id: ITEM, p_path: world.uploads[0].path },
    });
    expect(world.removed).toContainEqual([OLD]);
    expect(updated).toEqual([`org:${ORG}:menu`]);
  });

  it("stores JPEG with a .jpg name", async () => {
    await setMenuItemImage(send(file(JPG, "image/jpeg")));
    expect(world.uploads[0].path).toMatch(/\.jpg$/);
  });

  it("refuses a wrong declared type, without touching Storage", async () => {
    const r = await setMenuItemImage(send(file(PNG, "image/gif")));
    expect(r).toMatchObject({ ok: false, error: { code: "validation" } });
    expect(world.uploads).toHaveLength(0);
  });

  it("refuses SVG even when declared as an image type", async () => {
    const svg = Array.from(new TextEncoder().encode("<svg xmlns='x'></svg>"));
    const r = await setMenuItemImage(send(file(svg, "image/png")));
    expect(r).toMatchObject({
      ok: false,
      error: { code: "validation", fieldErrors: { image: ["menu.image.type"] } },
    });
    expect(world.uploads).toHaveLength(0);
  });

  it("refuses bytes that are not the declared type (JPEG bytes sent as PNG)", async () => {
    const r = await setMenuItemImage(send(file(JPG, "image/png")));
    expect(r).toMatchObject({ ok: false, error: { code: "validation" } });
    expect(world.uploads).toHaveLength(0);
  });

  it("refuses a file over 2 MB", async () => {
    const big = new File([new Uint8Array(2_097_153)], "x", { type: "image/png" });
    const r = await setMenuItemImage(send(big));
    expect(r).toMatchObject({
      ok: false,
      error: { code: "validation", fieldErrors: { image: ["menu.image.too_large"] } },
    });
    expect(world.uploads).toHaveLength(0);
  });

  it("refuses no file", async () => {
    const r = await setMenuItemImage(send(undefined));
    expect(r).toMatchObject({ ok: false, error: { code: "validation" } });
  });

  it("is forbidden without menu.manage", async () => {
    world.permissions = new Set();
    expect(await setMenuItemImage(send(file(PNG, "image/png")))).toMatchObject({
      ok: false,
      error: { code: "forbidden" },
    });
    expect(world.uploads).toHaveLength(0);
  });

  it("maps a refused upload (another organization's item) to forbidden", async () => {
    world.uploadError = { message: "new row violates row-level security policy" };
    expect(await setMenuItemImage(send(file(PNG, "image/png")))).toMatchObject({
      ok: false,
      error: { code: "forbidden" },
    });
    expect(world.rpcs).toHaveLength(0);
  });

  it("removes the new upload when pointing the item at it fails", async () => {
    world.rpcAnswers.set_menu_item_image = {
      data: null,
      error: { code: "P0002", message: "ITEM_NOT_FOUND" },
    };
    const r = await setMenuItemImage(send(file(PNG, "image/png")));
    expect(r).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(world.removed).toEqual([[world.uploads[0].path]]);
  });

  it("cleans up the images of items archived over 30 days ago on the way", async () => {
    const stale = `${ORG}/22000000-0000-4000-8000-000000000002/z.webp`;
    world.rpcAnswers.stale_menu_images = { data: [stale], error: null };
    await setMenuItemImage(send(file(PNG, "image/png")));
    expect(world.removed).toContainEqual([stale]);
    expect(world.rpcs.map((c) => c.name)).toEqual([
      "set_menu_item_image",
      "stale_menu_images",
      "clear_menu_image_paths",
    ]);
    expect(world.rpcs[2].args).toEqual({ p_org_id: ORG, p_paths: [stale] });
  });
});

describe("removeMenuItemImage", () => {
  it("clears the path and deletes the object", async () => {
    world.rpcAnswers.set_menu_item_image = { data: OLD, error: null };
    expect((await removeMenuItemImage({ orgId: ORG, id: ITEM })).ok).toBe(true);
    expect(world.rpcs[0].args).toEqual({ p_org_id: ORG, p_item_id: ITEM, p_path: undefined });
    expect(world.removed).toContainEqual([OLD]);
  });

  it("is forbidden without menu.manage", async () => {
    world.permissions = new Set();
    expect(await removeMenuItemImage({ orgId: ORG, id: ITEM })).toMatchObject({
      ok: false,
      error: { code: "forbidden" },
    });
  });
});
