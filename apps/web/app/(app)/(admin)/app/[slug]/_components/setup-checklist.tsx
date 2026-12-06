import Link from "next/link";
import { getTranslate } from "@/components/i18n/server";
import { Badge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button-variants";
import { Card } from "@/components/ui/card";
import { getSetupProgress } from "@/lib/actions/onboarding/setup-progress";
import type { SetupItemKey } from "@/lib/actions/onboarding/setup-progress-keys";
import { SetupError } from "./setup-error";

/** Where an item that can be done today leads. An item with no entry has no screen yet. */
const ITEM_HREF: Partial<Record<SetupItemKey, (slug: string) => string>> = {
  invite_staff: (slug) => `/app/${encodeURIComponent(slug)}/staff`,
};

/**
 * The dashboard's setup checklist. It reads `getSetupProgress` on every render, so it follows real
 * data: an item is ticked because the data says so, never because it was clicked. It shows nothing
 * for a member without `staff.manage` and nothing once every item is done. An item whose feature
 * does not exist yet says "Coming soon" and is not counted as a task. Render inside `<Suspense>`.
 */
export async function SetupChecklist({ orgId, slug }: { orgId: string; slug: string }) {
  const result = await getSetupProgress(orgId);
  if (!result.ok) {
    // No permission, or the org is not reachable: the layout already handles those; show nothing.
    if (
      [
        "forbidden",
        "no_membership",
        "org_suspended",
        "member_deactivated",
        "unauthenticated",
      ].includes(result.error.code)
    )
      return null;
    return <SetupError />;
  }
  const { items, complete } = result.data;
  if (complete) return null;

  const { t } = await getTranslate();
  const done = items.filter((item) => item.done).length;
  const total = items.length;
  return (
    <Card as="section" aria-labelledby="setup-title" className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="setup-title" className="text-h3 text-text">
            {t("setup.title")}
          </h2>
          <p className="text-body-sm text-text-secondary">{t("setup.progress", { done, total })}</p>
        </div>
        <div
          role="progressbar"
          aria-label={t("setup.progress.label")}
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={done}
          aria-valuetext={t("setup.progress", { done, total })}
          className="h-2 overflow-hidden rounded-full bg-dominant-200"
        >
          <div className="h-full bg-secondary-600" style={{ width: `${(done / total) * 100}%` }} />
        </div>
      </div>
      <ul className="flex flex-col divide-y divide-border">
        {items.map((item) => {
          const href = item.available && !item.done ? ITEM_HREF[item.key]?.(slug) : undefined;
          return (
            <li
              key={item.key}
              className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0"
            >
              <span
                aria-hidden="true"
                className={item.done ? "text-success-700" : "text-text-muted"}
              >
                {item.done ? "✓" : "○"}
              </span>
              <div className="flex min-w-0 flex-1 flex-col">
                <span
                  className={
                    item.done
                      ? "text-body text-text-secondary line-through"
                      : "text-body font-medium text-text"
                  }
                >
                  {t(`setup.item.${item.key}.title`)}
                  <span className="sr-only">
                    {" "}
                    ({item.done ? t("setup.status.done") : t("setup.status.todo")})
                  </span>
                </span>
                <span className="text-body-sm text-text-secondary">
                  {t(`setup.item.${item.key}.description`)}
                </span>
              </div>
              {!item.available ? <Badge tone="neutral">{t("setup.coming_soon")}</Badge> : null}
              {href ? (
                <Link href={href} className={buttonClasses({ variant: "soft", size: "sm" })}>
                  {t(`setup.item.${item.key}.action`)}
                </Link>
              ) : null}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
