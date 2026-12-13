import "server-only";
import { getAppEnv } from "../../env";
import { createAdminClient } from "../../supabase/admin";

/*
 * Table QR codes (M2-BE-04). The token is a secret of the printed code: never log it, never cache it.
 */

const TOKEN = /^[A-Za-z0-9_-]{22}$/;

/**
 * The URL a table's printed code holds. Built from configuration only, never from the request's
 * host, with the app URL's scheme (http locally).
 */
export function tableQrUrl(slug: string, token: string): string {
  const { NEXT_PUBLIC_APP_URL, NEXT_PUBLIC_ROOT_DOMAIN } = getAppEnv();
  const { protocol } = new URL(NEXT_PUBLIC_APP_URL);
  return `${protocol}//${slug}.${NEXT_PUBLIC_ROOT_DOMAIN}/t/${token}`;
}

export type QrTable = { slug: string; locationName: string; tableId: string; tableLabel: string };

/**
 * What a scanned code points to, or `null` when it is not available (unknown or rotated token,
 * deactivated table, area or location, suspended organization). For the public page of M4, which
 * must rate limit its callers (Arcjet) and check `slug` against its own host. Throws when the
 * database cannot answer.
 */
export async function resolveTableQr(token: string): Promise<QrTable | null> {
  if (!TOKEN.test(token)) return null;
  const { data, error } = await createAdminClient().rpc("resolve_table_qr", { p_token: token });
  if (error) throw new Error("qr_unavailable");
  if (!data) return null;
  const row = data as {
    slug: string;
    location_name: string;
    table_id: string;
    table_label: string;
  };
  return {
    slug: row.slug,
    locationName: row.location_name,
    tableId: row.table_id,
    tableLabel: row.table_label,
  };
}
