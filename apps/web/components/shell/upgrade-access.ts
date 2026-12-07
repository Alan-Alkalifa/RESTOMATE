import "server-only";
import { pathFor } from "@/app/_marketing/_lib/paths";
import type { Locale } from "@/components/i18n/locale";
import { getAppEnv } from "@/lib/env";
import type { UpgradeAccess } from "./upgrade";

/**
 * Where a restaurant can see the plans: the public pricing page on the root domain, in the visitor's
 * language, with the app's scheme (http locally). A billing screen arrives in M6; until then this is
 * the one place that exists. `null` when the public URLs aren't configured.
 */
export function pricingUrl(locale: Locale): string | null {
  try {
    const { NEXT_PUBLIC_APP_URL, NEXT_PUBLIC_ROOT_DOMAIN } = getAppEnv();
    const { protocol } = new URL(NEXT_PUBLIC_APP_URL);
    return `${protocol}//${NEXT_PUBLIC_ROOT_DOMAIN}${pathFor("pricing", locale)}`;
  } catch {
    return null;
  }
}

/** For a server page: whether the caller can manage billing, and where the plans are. */
export function getUpgradeAccess(canManageBilling: boolean, locale: Locale): UpgradeAccess {
  return { canUpgrade: canManageBilling, href: canManageBilling ? pricingUrl(locale) : null };
}
