import { z } from "zod";
import { UUID } from "../../../auth/keys";

/**
 * Zod schemas and types for the platform admin's tenant pages (M1-BE-04). Safe to import in a
 * client component (no server-only import, no secret). Messages are stable keys, never text.
 */

export const TENANT_PAGE_SIZE = 20;
export const TENANT_PAGE_SIZE_MAX = 100;
export const TENANT_SEARCH_MAX = 120;
/** How many audit entries the detail page gets. */
export const TENANT_AUDIT_LIMIT = 20;

const blankToUndefined = (v: unknown) =>
  v === null || (typeof v === "string" && v.trim() === "") ? undefined : v;

const optional = <S extends z.ZodType>(schema: S) => z.preprocess(blankToUndefined, schema);

const uuid = (error: string) => z.string({ error }).regex(UUID, { error });

export const listTenantsSchema = z.object({
  /** Part of a name or an address (slug). */
  search: optional(
    z
      .string({ error: "platform.search.invalid" })
      .trim()
      .max(TENANT_SEARCH_MAX, { error: "platform.search.invalid" })
      .optional(),
  ),
  packageKey: optional(
    z
      .string({ error: "platform.package.invalid" })
      .regex(/^[a-z][a-z0-9_]{1,31}$/, { error: "platform.package.invalid" })
      .optional(),
  ),
  status: optional(
    z.enum(["active", "suspended"], { error: "platform.status.invalid" }).optional(),
  ),
  page: optional(
    z.coerce
      .number({ error: "platform.page.invalid" })
      .int({ error: "platform.page.invalid" })
      .min(1, { error: "platform.page.invalid" })
      .max(100_000, { error: "platform.page.invalid" })
      .default(1),
  ),
  pageSize: optional(
    z.coerce
      .number({ error: "platform.page.invalid" })
      .int({ error: "platform.page.invalid" })
      .min(1, { error: "platform.page.invalid" })
      .max(TENANT_PAGE_SIZE_MAX, { error: "platform.page.invalid" })
      .default(TENANT_PAGE_SIZE),
  ),
});
export type ListTenantsInput = z.input<typeof listTenantsSchema>;

export const tenantSchema = z.object({ orgId: uuid("platform.org.invalid") });

export const ownerPasswordResetSchema = z.object({
  orgId: uuid("platform.org.invalid"),
  /** Which owner. Must be an active Owner of `orgId`. */
  userId: uuid("platform.owner.invalid"),
});

/** What `platform_list_tenants` answers. Anything else is treated as unavailable. */
export const tenantListRowsSchema = z.object({
  total: z.number().int().min(0),
  items: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      slug: z.string(),
      status: z.enum(["active", "suspended"]),
      created_at: z.string(),
      package_key: z.string().nullable(),
      package_name: z.string().nullable(),
      subscription_status: z.string().nullable(),
      location_count: z.number().int().min(0),
      last_activity_at: z.string().nullable(),
    }),
  ),
});

export type TenantStatus = "active" | "suspended";

export type TenantListItem = {
  orgId: string;
  name: string;
  slug: string;
  status: TenantStatus;
  signedUpAt: string;
  /** Null when there is no current subscription. */
  plan: { key: string; name: string; subscriptionStatus: string } | null;
  locationCount: number;
  /** Latest audit entry or sign-in by an active member. Null when there is neither. */
  lastActivityAt: string | null;
};

export type TenantList = {
  tenants: TenantListItem[];
  /** Every match, not only this page. */
  total: number;
  page: number;
  pageSize: number;
};

/** `limit: null` is unlimited. No current subscription is a limit of 0, as the database enforces. */
export type Usage = { used: number; limit: number | null };

export type TenantDetail = {
  tenant: {
    orgId: string;
    name: string;
    slug: string;
    status: TenantStatus;
    currency: string;
    timezone: string;
    signedUpAt: string;
  };
  /** `staff.used` is what the staff limit counts: active members plus open invitations. */
  usage: { locations: Usage; staff: Usage; tables: Usage };
  /** Newest first. At most one is current (`trialing`, `active` or `past_due`). */
  subscriptions: {
    id: string;
    packageKey: string;
    packageName: string;
    status: string;
    trialEndsAt: string | null;
    currentPeriodStart: string;
    currentPeriodEnd: string | null;
    canceledAt: string | null;
    createdAt: string;
  }[];
  owners: { userId: string; fullName: string | null; email: string | null }[];
  /** Newest first. Ids only, apart from the reason of a status change. */
  audit: {
    id: string;
    action: string;
    entityType: string | null;
    entityId: string | null;
    actorId: string | null;
    /** The platform admin's reason, on a suspension or reactivation only. Otherwise null. */
    reason: string | null;
    createdAt: string;
  }[];
};

/** Field name -> message keys. An unexpected Zod message becomes a generic key: no text, no value. */
export function fieldErrorsOf(error: z.ZodError): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const field = String(issue.path[0] ?? "form");
    const key = issue.message.startsWith("platform.") ? issue.message : "platform.field.invalid";
    const list = (out[field] ??= []);
    if (!list.includes(key)) list.push(key);
  }
  return out;
}
