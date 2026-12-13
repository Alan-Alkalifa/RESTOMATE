import Link from "next/link";
import { getTranslate } from "@/components/i18n/server";
import { LOCATION_PARAM } from "@/components/shell/location-param";
import { Badge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button-variants";
import { Card } from "@/components/ui/card";
import { getMenu } from "@/lib/actions/menu/read";
import { getSetupProgress } from "@/lib/actions/onboarding/setup-progress";
import type { SetupItemKey } from "@/lib/actions/onboarding/setup-progress-keys";
import { listLocations } from "@/lib/actions/organization/actions";
import { listCategoryStations } from "@/lib/actions/venue/stations";
import { getOrgContext } from "@/lib/auth";
import { SampleData } from "./sample-data";
import { SetupError } from "./setup-error";

/** Where an item that can be done today leads. An item with no entry has no screen yet. */
const ITEM_PATH: Partial<Record<SetupItemKey, string>> = {
  menu: "/menu",
  tables: "/venue",
  qr_codes: "/venue/qr",
  invite_staff: "/staff",
};

/** Offer the samples while the menu is empty, to someone who may add both menu and tables. */
async function sampleOffer(orgId: string) {
  const access = await getOrgContext({ orgId });
  if (!access.ok) return null;
  const { permissions } = access.ctx;
  if (!permissions.has("menu.manage") || !permissions.has("tables.manage")) return null;
  const menu = await getMenu({ orgId });
  return { offer: menu.ok && menu.data.categories.length === 0 };
}

/**
 * Per location, how many categories have no route and so go to its default station. Only for
 * `menu.manage`; a location with none, or with no station yet, is left out. A failed read leaves
 * the line out rather than breaking the checklist.
 */
async function unassignedByLocation(orgId: string) {
  const access = await getOrgContext({ orgId });
  if (!access.ok || !access.ctx.permissions.has("menu.manage")) return [];
  const locations = await listLocations({ orgId });
  if (!locations.ok) return [];
  const all = await Promise.all(
    locations.data.locations.map(async ({ id, name }) => {
      const routes = await listCategoryStations({ orgId, locationId: id });
      const count = routes.ok
        ? routes.data.categories.filter((c) => c.routedStationId === null && c.stationId !== null)
            .length
        : 0;
      return { id, name, count };
    }),
  );
  const several = locations.data.locations.length > 1;
  return all.filter((l) => l.count > 0).map((l) => ({ ...l, name: several ? l.name : null }));
}

/**
 * The dashboard's setup checklist. It reads `getSetupProgress` on every render, so it follows real
 * data: an item is ticked because the data says so, never because it was clicked. It shows nothing
 * for a member without `staff.manage` and nothing once every item is done. An item with no screen
 * yet says "Coming soon". Render inside `<Suspense>`.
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

  const [{ t }, unassigned, sample] = await Promise.all([
    getTranslate(),
    unassignedByLocation(orgId),
    sampleOffer(orgId),
  ]);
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
      {sample ? <SampleData orgId={orgId} offer={sample.offer} /> : null}
      <ul className="flex flex-col divide-y divide-border">
        {items.map((item) => {
          const path = item.done ? undefined : ITEM_PATH[item.key];
          const href = path ? `/app/${encodeURIComponent(slug)}${path}` : undefined;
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
              {!item.available && !href ? (
                <Badge tone="neutral">{t("setup.coming_soon")}</Badge>
              ) : null}
              {href ? (
                <Link href={href} className={buttonClasses({ variant: "soft", size: "sm" })}>
                  {t(`setup.item.${item.key}.action`)}
                </Link>
              ) : null}
            </li>
          );
        })}
      </ul>
      {unassigned.map(({ id, name, count }) => (
        <p key={id} className="text-body-sm">
          <Link
            href={`/app/${encodeURIComponent(slug)}/venue/stations?${LOCATION_PARAM}=${id}`}
            className="inline-flex min-h-11 items-center font-medium"
          >
            {name ? `${name}: ` : ""}
            {count === 1
              ? t("setup.unassigned_category_one")
              : t("setup.unassigned_categories", { count })}
          </Link>
        </p>
      ))}
    </Card>
  );
}
