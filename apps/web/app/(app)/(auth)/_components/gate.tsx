import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { DEFAULT_AFTER_LOGIN, getCurrentUser, safeNextPath } from "@/lib/auth";

/** First value of a query parameter (Next gives an array when it repeats). */
export function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

const LINK_ERRORS = ["invalid_link", "unavailable", "outcome_unknown"] as const;
export type LinkError = (typeof LINK_ERRORS)[number];

/** Why `/auth/confirm` sent the visitor here, or nothing for a value it never sends. */
export function linkErrorFrom(value: string | string[] | undefined): LinkError | undefined {
  const code = first(value);
  return LINK_ERRORS.find((known) => known === code);
}

/**
 * Signed-in users skip the auth pages. Reads the session, so it must render inside `<Suspense>`.
 * An unreachable Auth (`"unavailable"`) does not redirect: the form still works.
 */
export async function SignedOutOnly({ next, children }: { next?: string; children: ReactNode }) {
  const user = await getCurrentUser();
  if (user && user !== "unavailable") redirect(safeNextPath(next, DEFAULT_AFTER_LOGIN));
  return children;
}
