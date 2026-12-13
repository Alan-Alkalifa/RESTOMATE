"use server";

import {
  type ActionResult,
  type OrgContext,
  type PermissionKey,
  fail,
  getOrgContext,
  ok,
  refreshOrgPackage,
  requirePermission,
} from "../../auth";
import { trackOnboardingCompleted, trackOnboardingStep } from "../../analytics/funnel";
import { updateTag } from "next/cache";
import { createClient } from "../../supabase/server";
import { menuTag } from "../menu/tags";
import { locationErrorResult } from "../locations/errors";
import { fieldErrorsOf as locationFieldErrors, locationSchema } from "../locations/schemas";
import { onboardingErrorResult } from "./errors";
import { setupProgressTag } from "./setup-progress-keys";
import { logoPath, sniffLogoType } from "./logo";
import {
  type OnboardingStep,
  ONBOARDING_STEPS,
  brandingSchema,
  completeSchema,
  sampleDataSchema,
  fieldErrorsOf,
  orgRefSchema,
  readOnboardingInput,
} from "./schemas";

/*
 * Onboarding after the restaurant exists (M1-BE-02). The first step, name and site address, is
 * `createOrganization`. Each step here: parse with the shared schema, find the caller's membership,
 * `requirePermission`, then one database function (one transaction) that checks again. Every step
 * is safe to run twice. `input` is a `FormData` or a plain object; with `useActionState`, wrap it:
 * `(_prev, formData) => saveOnboardingBranding(formData)`. Nothing is logged. A step that moves
 * onboarding forward sends a funnel event with IDs only (`lib/analytics/funnel`).
 */

const BUCKET = "org-logos";

async function access(ref: { orgId?: string; orgSlug?: string }, permission?: PermissionKey) {
  const result = await getOrgContext(
    ref.orgId !== undefined ? { orgId: ref.orgId } : { slug: ref.orgSlug! },
  );
  if (!result.ok) return { ok: false as const, result: fail(result.reason) };
  if (permission) {
    const denied = requirePermission(result.ctx, permission);
    if (!denied.ok) return { ok: false as const, result: denied };
  }
  return { ok: true as const, ctx: result.ctx };
}

const stepOf = (value: unknown): OnboardingStep | null =>
  (ONBOARDING_STEPS as readonly unknown[]).includes(value) ? (value as OnboardingStep) : null;

export type OnboardingState = {
  orgId: string;
  slug: string;
  name: string;
  step: OnboardingStep;
  completedAt: string | null;
  /** The first location, to prefill its form. Null when the caller reaches none. */
  location: {
    name: string;
    address: string | null;
    timezone: string;
    currency: string;
    taxBps: number;
    serviceChargeBps: number;
    taxOnService: boolean;
    taxInclusive: boolean;
  } | null;
  branding: {
    brandPrimary: string | null;
    brandAccent: string | null;
    logoUrl: string | null;
  };
  plan: { packageKey: string; status: string; trialEndsAt: string | null } | null;
};

/**
 * Where an organization is in onboarding, with what was already answered, so the flow resumes after
 * a reload. Any active member; what they see is decided by the database. A user with no
 * organization yet is at the first step (`listMyOrganizations` is empty).
 */
export async function getOnboardingState(input: unknown): Promise<ActionResult<OnboardingState>> {
  const parsed = orgRefSchema.safeParse(readOnboardingInput(input));
  if (!parsed.success) return fail("validation", fieldErrorsOf(parsed.error));
  const member = await access(parsed.data);
  if (!member.ok) return member.result;
  const { org, package: pkg } = member.ctx;

  const supabase = await createClient();
  const [organization, locations] = await Promise.all([
    supabase
      .from("organizations")
      .select("onboarding_step, onboarding_completed_at, logo_path, brand_primary, brand_accent")
      .eq("id", org.id)
      .single(),
    supabase
      .from("locations")
      .select(
        "name, address, timezone, currency, tax_bps, service_charge_bps, tax_on_service, tax_inclusive",
      )
      .eq("org_id", org.id)
      // The one save_first_location edits.
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .limit(1),
  ]);
  if (organization.error || locations.error) return fail("unavailable");
  const row = organization.data;
  const step = stepOf(row.onboarding_step);
  if (!step) return fail("unavailable"); // an unknown step is never shown as a known one
  const first = locations.data[0];

  return ok({
    orgId: org.id,
    slug: org.slug,
    name: org.name,
    step,
    completedAt: row.onboarding_completed_at,
    location: first
      ? {
          name: first.name,
          address: first.address,
          timezone: first.timezone,
          currency: first.currency,
          taxBps: first.tax_bps,
          serviceChargeBps: first.service_charge_bps,
          taxOnService: first.tax_on_service,
          taxInclusive: first.tax_inclusive,
        }
      : null,
    branding: {
      brandPrimary: row.brand_primary,
      brandAccent: row.brand_accent,
      logoUrl: row.logo_path
        ? supabase.storage.from(BUCKET).getPublicUrl(row.logo_path).data.publicUrl
        : null,
    },
    plan: pkg
      ? {
          packageKey: pkg.package_key,
          status: pkg.subscription_status,
          trialEndsAt: pkg.trial_ends_at,
        }
      : null,
  });
}

/** Step "location": save the first location and move to branding. */
export async function saveOnboardingLocation(
  input: unknown,
): Promise<ActionResult<{ locationId: string; step: OnboardingStep }>> {
  const parsed = locationSchema.safeParse(readOnboardingInput(input));
  if (!parsed.success) return fail("validation", locationFieldErrors(parsed.error));
  const v = parsed.data;
  const member = await access(v, "locations.manage");
  if (!member.ok) return member.result;

  const supabase = await createClient();
  const before = await progressOf(supabase, member.ctx.org.id);
  const { data, error } = await supabase.rpc("onboarding_save_location", {
    p_org_id: member.ctx.org.id, // the verified org, never the caller's value
    p_name: v.name,
    // Left out, these take the database default (null).
    p_address: v.address,
    p_timezone: v.timezone,
    p_currency: v.currency,
    p_tax_bps: v.taxBps,
    p_service_charge_bps: v.serviceChargeBps,
    p_tax_on_service: v.taxOnService,
    p_tax_inclusive: v.taxInclusive,
  });
  if (error) return locationErrorResult(error);
  const row = data?.[0];
  const step = stepOf(row?.current_step);
  if (!row || !step) return fail("unknown");
  if (before?.step === "location" && step !== "location") {
    trackOnboardingStep(funnelMember(member.ctx), "location", before.createdAt);
  }
  return ok({ locationId: row.saved_location_id, step });
}

type Client = Awaited<ReturnType<typeof createClient>>;

const funnelMember = (ctx: OrgContext) => ({ userId: ctx.user.id, orgId: ctx.org.id });

/**
 * The step before a save, to tell a real move forward from a repeat. Null when it can't be read:
 * the save goes on and no event is sent.
 */
async function progressOf(supabase: Client, orgId: string) {
  const { data, error } = await supabase
    .from("organizations")
    .select("onboarding_step, created_at")
    .eq("id", orgId)
    .single();
  return error || !data ? null : { step: data.onboarding_step, createdAt: data.created_at };
}

/**
 * After a save that failed: delete the uploaded logo unless the organization uses it (the same file
 * sent again, or a save whose answer was lost). When that can't be told, the file stays.
 */
async function discardLogo(supabase: Client, orgId: string, path: string) {
  try {
    const { data, error } = await supabase
      .from("organizations")
      .select("logo_path")
      .eq("id", orgId)
      .single();
    if (error || data.logo_path === path) return;
    await supabase.storage.from(BUCKET).remove([path]);
  } catch {
    // An unused file in the organization's own folder. The save's own error is what matters.
  }
}

/**
 * Step "branding": colors and logo, or `skip`. The logo is checked here (size, declared type and
 * the file's first bytes), uploaded as the caller, then saved; if saving fails the upload is
 * removed. The colors are replaced by what is sent; without a file the stored logo is kept.
 */
export async function saveOnboardingBranding(
  input: unknown,
): Promise<ActionResult<{ step: OnboardingStep }>> {
  const parsed = brandingSchema.safeParse(readOnboardingInput(input));
  if (!parsed.success) return fail("validation", fieldErrorsOf(parsed.error));
  const v = parsed.data;
  const member = await access(v, "settings.branding");
  if (!member.ok) return member.result;
  const orgId = member.ctx.org.id;

  let upload: { bytes: Uint8Array; type: string; path: string } | undefined;
  if (!v.skip && v.logo) {
    const bytes = new Uint8Array(await v.logo.arrayBuffer());
    const type = sniffLogoType(bytes);
    if (!type || type !== v.logo.type)
      return fail("validation", { logo: ["onboarding.logo.type"] });
    upload = { bytes, type, path: logoPath(orgId, bytes, type) };
  }

  const supabase = await createClient();
  const before = await progressOf(supabase, orgId);
  if (upload) {
    // Refused before the upload when the step isn't open yet, so no file is left behind.
    if (!before) return fail("unavailable");
    if (before.step === "location")
      return fail("conflict", { form: ["onboarding.step.not_ready"] });

    const stored = await supabase.storage
      .from(BUCKET)
      .upload(upload.path, upload.bytes, { contentType: upload.type, upsert: true });
    if (stored.error) return fail("unavailable");
  }

  const { data, error } = await supabase.rpc("onboarding_save_branding", {
    p_org_id: orgId,
    p_brand_primary: v.skip ? undefined : v.brandPrimary,
    p_brand_accent: v.skip ? undefined : v.brandAccent,
    p_logo_path: upload?.path,
    p_skip: v.skip,
  });
  const row = data?.[0];
  const step = stepOf(row?.current_step);
  if (error || !row || !step) {
    if (upload) await discardLogo(supabase, orgId, upload.path);
    return error ? onboardingErrorResult(error) : fail("unknown");
  }

  if (before?.step === "branding" && step !== "branding") {
    trackOnboardingStep(funnelMember(member.ctx), "branding", before.createdAt);
  }

  if (row.previous_logo_path) {
    try {
      await supabase.storage.from(BUCKET).remove([row.previous_logo_path]);
    } catch {
      // The new logo is saved; the old file is only unused.
    }
  }
  return ok({ step });
}

/**
 * Step "plan", the last: choose a public package or keep the free trial, and mark onboarding
 * complete. The trial is counted from the day the restaurant was created.
 */
export async function completeOnboarding(
  input: unknown,
): Promise<ActionResult<{ packageKey: string; trialEndsAt: string | null; completedAt: string }>> {
  const parsed = completeSchema.safeParse(readOnboardingInput(input));
  if (!parsed.success) return fail("validation", fieldErrorsOf(parsed.error));
  const v = parsed.data;
  const member = await access(v, "billing.manage");
  if (!member.ok) return member.result;
  const orgId = member.ctx.org.id;

  const supabase = await createClient();
  const before = await progressOf(supabase, orgId);
  const { data, error } = await supabase.rpc("onboarding_complete", {
    p_org_id: orgId,
    p_package_key: v.packageKey,
  });
  if (error) return onboardingErrorResult(error);
  const row = data?.[0];
  if (!row) return fail("unknown");

  refreshOrgPackage(orgId); // features and limits follow the chosen plan at once
  if (before?.step === "plan") {
    trackOnboardingStep(funnelMember(member.ctx), "plan", before.createdAt);
    trackOnboardingCompleted(funnelMember(member.ctx), {
      packageKey: row.chosen_package_key,
      startedAt: before.createdAt,
      completedAt: row.completed_at,
      trialEndsAt: row.trial_end,
    });
  }
  return ok({
    packageKey: row.chosen_package_key,
    trialEndsAt: row.trial_end,
    completedAt: row.completed_at,
  });
}

/**
 * The optional quick start (M2-BE-11): a sample menu and up to six tables in the owner's language.
 * Once per organization: a second call changes nothing and answers `alreadyDone: true`. It follows
 * the plan: with a `max_tables` below 6 it makes what fits and reports how many. All or nothing.
 * It goes in the organization's first active location. Needs `menu.manage` and `tables.manage`.
 * Everything it makes is ordinary data the owner can edit or archive.
 */
export async function createSampleData(input: unknown): Promise<
  ActionResult<{
    alreadyDone: boolean;
    itemsCreated: number;
    tablesRequested: number;
    tablesCreated: number;
  }>
> {
  const parsed = sampleDataSchema.safeParse(readOnboardingInput(input));
  if (!parsed.success) return fail("validation", fieldErrorsOf(parsed.error));
  const v = parsed.data;
  const menu = await access(v, "menu.manage");
  if (!menu.ok) return menu.result;
  const tables = requirePermission(menu.ctx, "tables.manage");
  if (!tables.ok) return tables;
  const orgId = menu.ctx.org.id;

  const supabase = await createClient();
  const location = await supabase
    .from("locations")
    .select("id")
    .eq("org_id", orgId)
    .eq("is_active", true)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true })
    .limit(1);
  if (location.error) return fail("unavailable");
  const first = location.data?.[0];
  if (!first) return fail("not_found", { form: ["onboarding.sample.location_not_found"] });

  const { data, error } = await supabase.rpc("create_sample_data", {
    p_org_id: orgId,
    p_location_id: first.id,
    p_language: v.language,
  });
  if (error) return onboardingErrorResult(error);
  const row = data?.[0];
  if (!row) return fail("unknown");

  if (!row.already_done) {
    updateTag(menuTag(orgId));
    updateTag(setupProgressTag(orgId));
  }
  return ok({
    alreadyDone: row.already_done,
    itemsCreated: row.items_created,
    tablesRequested: row.tables_requested,
    tablesCreated: row.tables_created,
  });
}
