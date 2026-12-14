import { z } from "zod";
import { UUID } from "../../auth/keys";

/**
 * The Zod schemas of the onboarding steps (M1-BE-02), shared by the forms and the Server Actions
 * (no server-only import, no secret). Messages are stable keys, never text, and never echo what the
 * user typed. The first step (name and address of the site) is `createOrganizationSchema`; the
 * location step is `locationSchema` of the locations module.
 */

/** The same values as the org-logos bucket (M1-BE-12). */
export const LOGO_MAX_BYTES = 1_048_576;
export const LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export type LogoType = (typeof LOGO_TYPES)[number];

/** The step still to do, as stored on the organization. */
export const ONBOARDING_STEPS = ["location", "branding", "plan", "done"] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

const blankToUndefined = (v: unknown) =>
  v === null || (typeof v === "string" && v.trim() === "") ? undefined : v;

/** Which organization: exactly one of the two. Access comes from the signed-in membership. */
const orgRef = {
  orgId: z
    .string({ error: "onboarding.org.invalid" })
    .regex(UUID, { error: "onboarding.org.invalid" })
    .optional(),
  orgSlug: z
    .string({ error: "onboarding.org.invalid" })
    .trim()
    .min(1, { error: "onboarding.org.invalid" })
    .max(64, { error: "onboarding.org.invalid" })
    .optional(),
};
const oneOrg = (v: { orgId?: string; orgSlug?: string }) =>
  (v.orgId === undefined) !== (v.orgSlug === undefined);
const oneOrgError = { error: "onboarding.org.invalid", path: ["orgId"] };

export const orgRefSchema = z.object(orgRef).refine(oneOrg, oneOrgError);

const color = z.preprocess(
  blankToUndefined,
  z
    .string({ error: "onboarding.color.invalid" })
    .trim()
    .regex(/^#[0-9A-Fa-f]{6}$/, { error: "onboarding.color.invalid" })
    .optional(),
);

/** An empty file input sends a nameless file of size 0: that is "no logo". */
const logo = z.preprocess(
  (v) =>
    v === null || v === "" || (v instanceof Blob && v.size === 0 && !(v as File).name)
      ? undefined
      : v,
  z
    .instanceof(Blob, { error: "onboarding.logo.invalid" })
    .refine((f) => f.size > 0, { error: "onboarding.logo.invalid" })
    .refine((f) => f.size <= LOGO_MAX_BYTES, { error: "onboarding.logo.too_large" })
    .refine((f) => (LOGO_TYPES as readonly string[]).includes(f.type), {
      error: "onboarding.logo.type",
    })
    .optional(),
);

export const brandingSchema = z
  .object({
    ...orgRef,
    /** Move on without changing anything. Colors and logo are then ignored. */
    skip: z.preprocess(
      (v) =>
        v === "on" || v === "true"
          ? true
          : v === "false" || v === undefined || v === ""
            ? false
            : v,
      z.boolean({ error: "onboarding.field.invalid" }),
    ),
    brandPrimary: color,
    brandAccent: color,
    logo,
  })
  .refine(oneOrg, oneOrgError);
export type BrandingInput = z.input<typeof brandingSchema>;

export const completeSchema = z
  .object({
    ...orgRef,
    /** `PublicPackage.key`. Blank keeps the trial the restaurant started with. */
    packageKey: z.preprocess(
      blankToUndefined,
      z
        .string({ error: "onboarding.package.unavailable" })
        .regex(/^[a-z][a-z0-9_]{1,31}$/, { error: "onboarding.package.unavailable" })
        .optional(),
    ),
  })
  .refine(oneOrg, oneOrgError);
export type CompleteInput = z.input<typeof completeSchema>;

/** The sample-data quick start (M2-BE-11). The language is the owner's: names come out in it. */
export const sampleDataSchema = z
  .object({
    ...orgRef,
    language: z.enum(["en", "id"], { error: "onboarding.language.invalid" }),
  })
  .refine(oneOrg, oneOrgError);
export type SampleDataInput = z.input<typeof sampleDataSchema>;

/** `FormData` (files included) or a plain object, as a plain object. */
export function readOnboardingInput(raw: unknown): Record<string, unknown> {
  if (raw instanceof FormData) return Object.fromEntries(raw.entries());
  return typeof raw === "object" && raw !== null && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};
}

/** Field name -> message keys. An unexpected Zod message becomes a generic key: no text, no value. */
export function fieldErrorsOf(error: z.ZodError): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const field = String(issue.path[0] ?? "form");
    const key = issue.message.startsWith("onboarding.")
      ? issue.message
      : "onboarding.field.invalid";
    const list = (out[field] ??= []);
    if (!list.includes(key)) list.push(key);
  }
  return out;
}
