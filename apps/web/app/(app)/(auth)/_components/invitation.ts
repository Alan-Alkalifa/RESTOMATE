import { safeNextPath } from "@/lib/auth/next";

/**
 * Whether `next` leads to accepting an invitation (`/invite/accept?token=...`). Only a safe same-site
 * path counts. Invited staff can still sign up while public signup is off, so they keep the form;
 * the server (Auth's hook) is what decides, not this check.
 */
export function isInvitationPath(next: string | undefined): boolean {
  const path = safeNextPath(next, "");
  return /^\/invite\/accept(?:[?#]|$)/.test(path);
}
