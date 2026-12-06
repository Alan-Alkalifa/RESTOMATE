"use client";

import type { ReactNode } from "react";
import { useI18n } from "@/components/i18n/provider";
import { buttonClasses } from "@/components/ui/button-variants";
import { Card } from "@/components/ui/card";
import { cn } from "@/components/ui/cn";
import type { FeatureKey } from "@/lib/auth/keys";

/**
 * Who can act on an upgrade. `canUpgrade` is true for a member who can manage billing: they get the
 * link. Everyone else is told whom to ask. `href` is where plans can be seen (`null` hides the link:
 * no screen can send anyone there). Built on the server with `getUpgradeAccess`.
 */
export type UpgradeAccess = { canUpgrade: boolean; href: string | null };

/** What a screen uses when it was not given one: no link, and "ask the person who manages billing". */
export const NO_UPGRADE: UpgradeAccess = { canUpgrade: false, href: null };

function Lock() {
  return (
    <svg
      aria-hidden="true"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="mt-0.5 shrink-0 text-secondary-700"
    >
      <rect x="4" y="11" width="16" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </svg>
  );
}

function PlansLink({ access }: { access: UpgradeAccess }) {
  const { t } = useI18n();
  if (!access.canUpgrade || !access.href) return null;
  return (
    // The pricing page is on the public site, outside the app: a plain link, same tab.
    <a href={access.href} className={buttonClasses({ variant: "primary", size: "sm" })}>
      {t("upgrade.cta")}
    </a>
  );
}

/**
 * A feature the plan doesn't include. It stays on the screen and says so, in place of the thing that
 * would not work: nothing is hidden and nothing is left to fail. Give a disabled control
 * `aria-describedby={id}` so a screen reader hears why it is off.
 */
export function UpgradeCard({
  feature,
  access,
  id,
  className,
  children,
}: {
  feature: FeatureKey;
  access: UpgradeAccess;
  id?: string;
  className?: string;
  /** Anything extra the screen wants to say, such as what still works. */
  children?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <Card id={id} role="status" className={cn("flex items-start gap-3 bg-primary-soft", className)}>
      <Lock />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <h2 className="text-h3 text-text">
          {t("upgrade.locked.title", { feature: t(`upgrade.feature.${feature}`) })}
        </h2>
        <p className="text-body text-text-secondary">
          {t(access.canUpgrade ? "upgrade.locked.billing" : "upgrade.locked.member")}
        </p>
        {children}
        <div>
          <PlansLink access={access} />
        </div>
      </div>
    </Card>
  );
}

/** A plan limit that is used up, in a line: what the limit is, and what to do about it. */
export function UpgradeNotice({
  limit,
  max,
  access,
  className,
}: {
  limit: "staff" | "locations" | "tables";
  max: number;
  access: UpgradeAccess;
  className?: string;
}) {
  const { t, number } = useI18n();
  return (
    <Card
      role="status"
      className={cn("flex items-start gap-3 border-warning-700/30 bg-warning-50", className)}
    >
      <Lock />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <p className="text-body text-warning-700">
          {t(`upgrade.limit.${limit}`, { max: number(max) })}{" "}
          {t(access.canUpgrade ? "upgrade.limit.billing" : "upgrade.limit.member")}
        </p>
        <div>
          <PlansLink access={access} />
        </div>
      </div>
    </Card>
  );
}
