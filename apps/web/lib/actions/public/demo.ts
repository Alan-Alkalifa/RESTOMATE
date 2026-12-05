import { getAppEnv } from "../../env";
import { DEMO_SLUG } from "./types";

/**
 * Where the "try the demo" link points: the Demo Restaurant's customer site. Until M4 gives tenants
 * their subdomain, that is the `/s/[slug]` route on the root domain, with the app URL's scheme
 * (http locally). `null` when the two public URLs are not configured: hide the link.
 */
export function getDemoStorefrontUrl(): string | null {
  try {
    const { NEXT_PUBLIC_APP_URL, NEXT_PUBLIC_ROOT_DOMAIN } = getAppEnv();
    const { protocol } = new URL(NEXT_PUBLIC_APP_URL);
    return `${protocol}//${NEXT_PUBLIC_ROOT_DOMAIN}/s/${DEMO_SLUG}`;
  } catch {
    return null;
  }
}
