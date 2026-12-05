import { z } from "zod";
import { UUID } from "../../../auth/keys";

/**
 * The one schema for suspend and reactivate (M1-BE-05). Safe to import in a client component.
 * The reason is visible to platform admins only: the restaurant sees the suspended notice.
 */

export const STATUS_REASON_MIN = 3;
export const STATUS_REASON_MAX = 500;

/** Characters, not UTF-16 units: the database counts code points. */
const length = (s: string) => [...s].length;

export const setTenantStatusSchema = z.object({
  orgId: z.string({ error: "platform.org.invalid" }).regex(UUID, { error: "platform.org.invalid" }),
  status: z.enum(["active", "suspended"], { error: "platform.status.invalid" }),
  reason: z
    .string({ error: "platform.reason.invalid" })
    .trim()
    .refine((r) => length(r) >= STATUS_REASON_MIN && length(r) <= STATUS_REASON_MAX, {
      error: "platform.reason.invalid",
    }),
});
export type SetTenantStatusInput = z.input<typeof setTenantStatusSchema>;
