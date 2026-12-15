import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const updateTag = vi.hoisted(() => vi.fn());
vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn(), updateTag }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

const funnel = vi.hoisted(() => ({
  trackOnboardingStep: vi.fn(),
  trackOnboardingCompleted: vi.fn(),
}));
vi.mock("../../analytics/funnel", () => funnel);

import { PERMISSION_KEYS, packageTag } from "../../auth/keys";
import type { OrgContext } from "../../auth/org";
import { LOGO_MAX_BYTES } from "./schemas";

const ORG = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const USER = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const CREATED = "2026-12-05T00:00:00Z";
const LOCATION = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const OLD_LOGO = `${ORG}/old.png`;

type Answer = { data: unknown; error: unknown };
const dbError = (message: string, code = "P0001"): Answer => ({
  data: null,
  error: { code, message },
});
const lost: Answer = { data: null, error: { message: "fetch failed" } };

const world = {} as {
  org: unknown;
  rpc: Record<string, Answer>;
  calls: { fn: string; args: Record<string, unknown> }[];
  organization: Answer;
  /** Answers for the next organization reads, before `organization`. */
  organizationNext: Answer[];
  locations: Answer;
  uploadError: unknown;
  removeThrows: boolean;
  files: Set<string>;
  uploads: { path: string; options: unknown }[];
};

const ctx = (permissions: readonly string[] = PERMISSION_KEYS) => ({
  ok: true,
  ctx: {
    user: { id: USER },
    org: { id: ORG, slug: "warung", name: "Warung" },
    permissions: new Set(permissions),
    package: { package_key: "trial", subscription_status: "trialing", trial_ends_at: "2026-12-19" },
  } as unknown as OrgContext,
});

vi.mock("../../auth/org", async (original) => ({
  ...(await original<typeof import("../../auth/org")>()),
  getOrgContext: async () => world.org,
}));
vi.mock("../../supabase/server", () => ({
  createClient: async () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      world.calls.push({ fn, args });
      return world.rpc[fn];
    },
    from: (table: string) => {
      const answer = () =>
        table === "organizations"
          ? (world.organizationNext.shift() ?? world.organization)
          : world.locations;
      const query = {
        select: () => query,
        eq: () => query,
        order: () => query,
        single: async () => answer(),
        limit: async () => answer(),
      };
      return query;
    },
    storage: {
      from: () => ({
        upload: async (path: string, _body: unknown, options: unknown) => {
          world.uploads.push({ path, options });
          if (world.uploadError) return { error: world.uploadError };
          world.files.add(path);
          return { error: null };
        },
        remove: async (paths: string[]) => {
          if (world.removeThrows) throw new Error("storage down");
          for (const p of paths) world.files.delete(p);
          return { error: null };
        },
        getPublicUrl: (path: string) => ({ data: { publicUrl: `https://cdn.test/${path}` } }),
      }),
    },
  }),
}));

import {
  completeOnboarding,
  createSampleData,
  getOnboardingState,
  saveOnboardingBranding,
  saveOnboardingLocation,
} from "./actions";

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3];
const file = (
  bytes: number[] | Uint8Array<ArrayBuffer> = PNG,
  type = "image/png",
  name = "l.png",
) => new File([new Uint8Array(bytes)], name, { type });

const form = (fields: Record<string, string | Blob>) => {
  const data = new FormData();
  for (const [k, v] of Object.entries({ orgId: ORG, ...fields })) data.append(k, v);
  return data;
};

const organizationRow = (over: Record<string, unknown> = {}): Answer => ({
  data: {
    onboarding_step: "branding",
    created_at: CREATED,
    onboarding_completed_at: null,
    logo_path: OLD_LOGO,
    brand_primary: "#112233",
    brand_accent: null,
    ...over,
  },
  error: null,
});

beforeEach(() => {
  updateTag.mockClear();
  funnel.trackOnboardingStep.mockClear();
  funnel.trackOnboardingCompleted.mockClear();
  Object.assign(world, {
    org: ctx(),
    calls: [],
    rpc: {
      onboarding_save_location: {
        data: [{ saved_location_id: LOCATION, current_step: "branding" }],
        error: null,
      },
      onboarding_save_branding: {
        data: [{ current_step: "plan", previous_logo_path: OLD_LOGO }],
        error: null,
      },
      onboarding_complete: {
        data: [{ completed_at: "2026-12-05", chosen_package_key: "big", trial_end: "2027-01-01" }],
        error: null,
      },
    },
    organization: organizationRow(),
    organizationNext: [],
    locations: {
      data: [
        {
          name: "Pusat",
          address: null,
          timezone: "Asia/Jakarta",
          currency: "IDR",
          tax_bps: 1100,
          service_charge_bps: 0,
          tax_on_service: false,
          tax_inclusive: false,
        },
      ],
      error: null,
    },
    uploadError: null,
    removeThrows: false,
    files: new Set([OLD_LOGO]),
    uploads: [],
  });
});

describe("permissions and access", () => {
  it.each([
    ["location", saveOnboardingLocation, "locations.manage", { name: "Pusat" }],
    ["branding", saveOnboardingBranding, "settings.branding", { logo: file() }],
    ["plan", completeOnboarding, "billing.manage", {}],
  ] as const)("%s needs %s", async (_n, action, permission, fields) => {
    world.org = ctx(PERMISSION_KEYS.filter((p) => p !== permission));
    expect(await action(form(fields))).toEqual({ ok: false, error: { code: "forbidden" } });
    expect(world.calls).toEqual([]);
    expect(world.uploads).toEqual([]);
  });

  it.each([getOnboardingState, saveOnboardingBranding, completeOnboarding])(
    "refuses a non-member before touching anything",
    async (action) => {
      world.org = { ok: false, reason: "no_membership" };
      expect(await action({ orgId: ORG })).toEqual({
        ok: false,
        error: { code: "no_membership" },
      });
      expect(world.calls).toEqual([]);
    },
  );
});

describe("getOnboardingState (resume)", () => {
  it("gives the step and every stored answer", async () => {
    expect(await getOnboardingState({ orgSlug: "warung" })).toEqual({
      ok: true,
      data: {
        orgId: ORG,
        slug: "warung",
        name: "Warung",
        step: "branding",
        completedAt: null,
        location: {
          name: "Pusat",
          address: null,
          timezone: "Asia/Jakarta",
          currency: "IDR",
          taxBps: 1100,
          serviceChargeBps: 0,
          taxOnService: false,
          taxInclusive: false,
        },
        branding: {
          brandPrimary: "#112233",
          brandAccent: null,
          logoUrl: `https://cdn.test/${OLD_LOGO}`,
        },
        plan: { packageKey: "trial", status: "trialing", trialEndsAt: "2026-12-19" },
      },
    });
  });

  it.each([
    ["a failed read", () => (world.organization = dbError("x"))],
    ["an unknown step", () => (world.organization = organizationRow({ onboarding_step: "new" }))],
  ])("is unavailable on %s", async (_n, arrange) => {
    arrange();
    expect(await getOnboardingState({ orgId: ORG })).toEqual({
      ok: false,
      error: { code: "unavailable" },
    });
  });
});

describe("saveOnboardingLocation", () => {
  it("saves through one function for the verified org, and twice is the same", async () => {
    const input = { orgId: ORG, name: " Pusat ", taxBps: "1100" };
    const expected = { ok: true, data: { locationId: LOCATION, step: "branding" } };
    expect(await saveOnboardingLocation(input)).toEqual(expected);
    expect(await saveOnboardingLocation(input)).toEqual(expected);
    expect(world.calls.map((c) => c.fn)).toEqual([
      "onboarding_save_location",
      "onboarding_save_location",
    ]);
    expect(world.calls[0]?.args).toMatchObject({ p_org_id: ORG, p_name: "Pusat", p_tax_bps: 1100 });
  });

  it("uses the location module's keys for a bad input and a database refusal", async () => {
    expect(await saveOnboardingLocation({ orgId: ORG, name: "" })).toMatchObject({
      error: { code: "validation", fieldErrors: { name: ["location.name.required"] } },
    });
    expect(world.calls).toEqual([]);
    world.rpc.onboarding_save_location = dbError("invalid timezone", "22023");
    expect(await saveOnboardingLocation({ orgId: ORG, name: "P" })).toMatchObject({
      error: { code: "validation", fieldErrors: { timezone: ["location.timezone.invalid"] } },
    });
  });
});

describe("saveOnboardingBranding: the logo", () => {
  it.each([
    ["too large", file(new Uint8Array(LOGO_MAX_BYTES + 1)), "onboarding.logo.too_large"],
    ["an SVG", file([60, 115], "image/svg+xml", "l.svg"), "onboarding.logo.type"],
    ["a GIF", file([71, 73, 70], "image/gif", "l.gif"), "onboarding.logo.type"],
    ["not the declared type", file([60, 63, 120, 109, 108], "image/png"), "onboarding.logo.type"],
    ["a PNG declared as JPEG", file(PNG, "image/jpeg"), "onboarding.logo.type"],
    ["an empty named file", file([], "image/png"), "onboarding.logo.invalid"],
    ["not a file", "logo.png", "onboarding.logo.invalid"],
  ])("refuses %s, and nothing is stored", async (_n, logo, key) => {
    expect(await saveOnboardingBranding(form({ logo }))).toEqual({
      ok: false,
      error: { code: "validation", fieldErrors: { logo: [key] } },
    });
    expect(world.uploads).toEqual([]);
    expect(world.calls).toEqual([]);
  });

  it.each([
    ["image/png", PNG, "png"],
    ["image/jpeg", [0xff, 0xd8, 0xff, 0xe0], "jpg"],
    ["image/webp", [82, 73, 70, 70, 4, 0, 0, 0, 87, 69, 66, 80], "webp"],
  ])("accepts %s at a name inside the org folder", async (type, bytes, extension) => {
    expect((await saveOnboardingBranding(form({ logo: file(bytes, type) }))).ok).toBe(true);
    const { path, options } = world.uploads[0]!;
    expect(path).toMatch(new RegExp(`^${ORG}/[0-9a-f]{32}\\.${extension}$`));
    expect(options).toEqual({ contentType: type, upsert: true });
    expect([...world.files]).toEqual([path]); // the old one is gone
  });

  it("accepts a file of exactly 1 MB", async () => {
    const bytes = new Uint8Array(LOGO_MAX_BYTES);
    bytes.set(PNG);
    expect((await saveOnboardingBranding(form({ logo: file(bytes) }))).ok).toBe(true);
  });

  it("names the same file the same, so a double submit makes one object", async () => {
    await saveOnboardingBranding(form({ logo: file() }));
    world.rpc.onboarding_save_branding = {
      data: [{ current_step: "plan", previous_logo_path: null }],
      error: null,
    };
    await saveOnboardingBranding(form({ logo: file() }));
    expect(world.uploads[0]?.path).toBe(world.uploads[1]?.path);
    expect([...world.files]).toEqual([world.uploads[0]?.path]);
  });

  it("treats an empty file input as no logo", async () => {
    const empty = new File([], "", { type: "application/octet-stream" });
    expect((await saveOnboardingBranding(form({ logo: empty, brandPrimary: "#abcdef" }))).ok).toBe(
      true,
    );
    expect(world.uploads).toEqual([]);
    expect(world.calls[0]?.args).toMatchObject({
      p_brand_primary: "#abcdef",
      p_logo_path: undefined,
    });
  });

  it("skip sends no color and no file", async () => {
    expect(
      await saveOnboardingBranding(form({ skip: "true", brandPrimary: "#abcdef", logo: file() })),
    ).toEqual({ ok: true, data: { step: "plan" } });
    expect(world.uploads).toEqual([]);
    expect(world.calls[0]?.args).toMatchObject({ p_skip: true, p_brand_primary: undefined });
  });
});

describe("saveOnboardingBranding: injected failures", () => {
  const save = () => saveOnboardingBranding(form({ logo: file() }));

  it("upload fails: nothing is saved", async () => {
    world.uploadError = { message: "no" };
    expect(await save()).toEqual({ ok: false, error: { code: "unavailable" } });
    expect(world.calls).toEqual([]);
  });

  it.each([
    ["the database refuses", dbError("bad", "23514"), "validation"],
    ["the answer is lost", lost, "unavailable"],
    ["the answer is empty", { data: [], error: null }, "unknown"],
  ])("save fails (%s): the upload is removed", async (_n, answer, code) => {
    world.rpc.onboarding_save_branding = answer;
    expect(await save()).toMatchObject({ ok: false, error: { code } });
    expect([...world.files]).toEqual([OLD_LOGO]);
  });

  it("keeps the file when the organization already uses it, or that can't be read", async () => {
    await save();
    const path = world.uploads[0]!.path;
    world.rpc.onboarding_save_branding = lost;

    world.organization = organizationRow({ logo_path: path });
    await save();
    expect(world.files.has(path)).toBe(true);

    // The step read succeeds, the read after the failure does not.
    world.files.delete(path);
    world.organization = organizationRow();
    world.organizationNext = [organizationRow(), dbError("down")];
    await save();
    expect(world.files.has(path)).toBe(true);
  });

  it("does not upload before the location step is done", async () => {
    world.organization = organizationRow({ onboarding_step: "location" });
    expect(await save()).toEqual({
      ok: false,
      error: { code: "conflict", fieldErrors: { form: ["onboarding.step.not_ready"] } },
    });
    expect(world.uploads).toEqual([]);
    expect(world.calls).toEqual([]);
  });

  it("succeeds when only the old file can't be deleted", async () => {
    world.removeThrows = true;
    expect(await save()).toEqual({ ok: true, data: { step: "plan" } });
  });
});

describe("completeOnboarding", () => {
  it("sends the chosen package and refreshes the org's package", async () => {
    expect(await completeOnboarding({ orgId: ORG, packageKey: "big" })).toEqual({
      ok: true,
      data: { packageKey: "big", trialEndsAt: "2027-01-01", completedAt: "2026-12-05" },
    });
    expect(world.calls).toEqual([
      { fn: "onboarding_complete", args: { p_org_id: ORG, p_package_key: "big" } },
    ]);
    expect(updateTag).toHaveBeenCalledWith(packageTag(ORG));
  });

  it("keeps the trial when the package is blank", async () => {
    await completeOnboarding({ orgId: ORG, packageKey: "" });
    expect(world.calls[0]?.args).toEqual({ p_org_id: ORG, p_package_key: undefined });
  });

  it.each([
    [dbError("ONBOARDING_STEP"), "conflict", "onboarding.step.not_ready"],
    [dbError("ONBOARDING_COMPLETE"), "conflict", "onboarding.completed"],
    [dbError("PACKAGE_UNAVAILABLE"), "validation", "onboarding.package.unavailable"],
    [dbError("PACKAGE_NO_TRIAL"), "validation", "onboarding.package.no_trial"],
    [dbError("SUBSCRIPTION_NOT_TRIAL"), "conflict", "onboarding.plan.not_trial"],
    [dbError("PLAN_LIMIT:staff"), "feature_unavailable", "org.plan_limit.staff"],
    [dbError("PLAN_LIMIT:locations"), "feature_unavailable", "org.plan_limit.locations"],
    [dbError("PLAN_LIMIT:tables"), "feature_unavailable", "org.plan_limit.tables"],
    [dbError("secret text", "XX000"), "unknown", undefined],
    [lost, "unavailable", undefined],
  ])("injected failure %j: %s, and no cache refresh", async (answer, code, key) => {
    world.rpc.onboarding_complete = answer;
    const result = await completeOnboarding({ orgId: ORG, packageKey: "big" });
    expect(result).toMatchObject({ ok: false, error: { code } });
    if (key) expect(JSON.stringify(result)).toContain(key);
    expect(JSON.stringify(result)).not.toContain("secret text");
    expect(updateTag).not.toHaveBeenCalled();
  });
});

describe("funnel events: once per real move forward", () => {
  const member = { userId: USER, orgId: ORG };
  const at = (onboarding_step: string) => {
    world.organization = organizationRow({ onboarding_step });
  };
  const location = () => saveOnboardingLocation({ orgId: ORG, name: "Pusat" });
  const branding = () => saveOnboardingBranding(form({ skip: "true" }));
  const plan = () => completeOnboarding({ orgId: ORG, packageKey: "big" });

  it("reports the location and branding steps when they move", async () => {
    at("location");
    await location();
    at("branding");
    await branding();
    expect(funnel.trackOnboardingStep.mock.calls).toEqual([
      [member, "location", CREATED],
      [member, "branding", CREATED],
    ]);
  });

  it("reports the last step and completion", async () => {
    at("plan");
    await plan();
    expect(funnel.trackOnboardingStep.mock.calls).toEqual([[member, "plan", CREATED]]);
    expect(funnel.trackOnboardingCompleted.mock.calls).toEqual([
      [
        member,
        {
          packageKey: "big",
          startedAt: CREATED,
          completedAt: "2026-12-05",
          trialEndsAt: "2027-01-01",
        },
      ],
    ]);
  });

  it.each([
    ["location saved again", "branding", location],
    ["branding saved again", "plan", branding],
    ["the plan chosen again", "done", plan],
  ])("reports nothing for %s", async (_n, step, save) => {
    at(step);
    expect(await save()).toMatchObject({ ok: true });
    expect(funnel.trackOnboardingStep).not.toHaveBeenCalled();
    expect(funnel.trackOnboardingCompleted).not.toHaveBeenCalled();
  });

  it.each([
    ["location", "location", "onboarding_save_location", location],
    ["branding", "branding", "onboarding_save_branding", branding],
    ["plan", "plan", "onboarding_complete", plan],
  ])("reports nothing when saving the %s step fails", async (_n, step, fn, save) => {
    at(step);
    world.rpc[fn] = lost;
    expect(await save()).toMatchObject({ ok: false });
    expect(funnel.trackOnboardingStep).not.toHaveBeenCalled();
    expect(funnel.trackOnboardingCompleted).not.toHaveBeenCalled();
  });

  it("saves without an event when the step before can't be read", async () => {
    world.organization = dbError("down");
    expect(await plan()).toMatchObject({ ok: true });
    expect(funnel.trackOnboardingCompleted).not.toHaveBeenCalled();
  });
});

describe("createSampleData", () => {
  const SAMPLE = {
    already_done: false,
    items_created: 5,
    tables_requested: 6,
    tables_created: 6,
  };
  beforeEach(() => {
    world.locations = { data: [{ id: LOCATION }], error: null };
    world.rpc.create_sample_data = { data: [SAMPLE], error: null };
  });

  it("calls the database once with the first location and the language, and refreshes the menu", async () => {
    const result = await createSampleData({ orgId: ORG, language: "id" });
    expect(result).toEqual({
      ok: true,
      data: { alreadyDone: false, itemsCreated: 5, tablesRequested: 6, tablesCreated: 6 },
    });
    expect(world.calls).toEqual([
      {
        fn: "create_sample_data",
        args: { p_org_id: ORG, p_location_id: LOCATION, p_language: "id" },
      },
    ]);
    expect(updateTag).toHaveBeenCalledWith(`org:${ORG}:menu`);
    expect(updateTag).toHaveBeenCalledWith(`org:${ORG}:setup-progress`);
  });

  it("reports fewer tables when the plan allows fewer, and a repeat as already done", async () => {
    world.rpc.create_sample_data = { data: [{ ...SAMPLE, tables_created: 4 }], error: null };
    expect(await createSampleData({ orgId: ORG, language: "en" })).toMatchObject({
      ok: true,
      data: { tablesRequested: 6, tablesCreated: 4 },
    });
    updateTag.mockClear();
    world.rpc.create_sample_data = {
      data: [{ already_done: true, items_created: 0, tables_requested: 6, tables_created: 0 }],
      error: null,
    };
    expect(await createSampleData({ orgId: ORG, language: "en" })).toEqual({
      ok: true,
      data: { alreadyDone: true, itemsCreated: 0, tablesRequested: 6, tablesCreated: 0 },
    });
    expect(updateTag).not.toHaveBeenCalled();
  });

  it("needs both menu.manage and tables.manage, and asks the database nothing without them", async () => {
    for (const missing of ["menu.manage", "tables.manage"]) {
      world.org = ctx(PERMISSION_KEYS.filter((k) => k !== missing));
      world.calls = [];
      expect(await createSampleData({ orgId: ORG, language: "en" })).toMatchObject({
        ok: false,
        error: { code: "forbidden" },
      });
      expect(world.calls).toEqual([]);
    }
  });

  it("validates the language and which organization", async () => {
    expect(await createSampleData({ orgId: ORG, language: "fr" })).toMatchObject({
      error: { code: "validation", fieldErrors: { language: ["onboarding.language.invalid"] } },
    });
    expect(await createSampleData({ language: "en" })).toMatchObject({
      error: { code: "validation" },
    });
    expect(world.calls).toEqual([]);
  });

  it("answers not_found when the organization has no active location", async () => {
    world.locations = { data: [], error: null };
    expect(await createSampleData({ orgId: ORG, language: "en" })).toEqual({
      ok: false,
      error: { code: "not_found", fieldErrors: { form: ["onboarding.sample.location_not_found"] } },
    });
    expect(world.calls).toEqual([]);
  });

  it.each([
    [dbError("FORBIDDEN", "42501"), "forbidden"],
    [dbError("LANGUAGE_INVALID"), "validation"],
    [dbError("LOCATION_NOT_FOUND", "P0002"), "not_found"],
    [dbError("secret text", "XX000"), "unknown"],
    [lost, "unavailable"],
  ])("injected failure %j: %s, no refresh, nothing leaked", async (answer, code) => {
    world.rpc.create_sample_data = answer;
    const result = await createSampleData({ orgId: ORG, language: "en" });
    expect(result).toMatchObject({ ok: false, error: { code } });
    expect(JSON.stringify(result)).not.toContain("secret text");
    expect(updateTag).not.toHaveBeenCalled();
  });
});
