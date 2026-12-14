import { connection } from "next/server";
import { Suspense } from "react";
import { getLocale } from "@/components/i18n/server";
import { NoAccess } from "@/components/shell/notices";
import { getUpgradeAccess } from "@/components/shell/upgrade-access";
import { listAreas, listTables } from "@/lib/actions/venue/actions";
import { getOrgContext } from "@/lib/auth";
import { FreshOnReturn } from "../_components/fresh-on-return";
import { FloorPlanScreen } from "../_components/floor-plan-screen";
import { NoLocation } from "../_components/no-location";
import { VenueLoading, VenueUnavailable } from "../_components/states";
import { resolveVenueLocation, type VenueSearch } from "../_lib/location";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<VenueSearch>;
};

/** The floor plan of one location: its areas and tables, placed on a grid. */
async function Floor({ params, searchParams }: Props) {
  const { slug } = await params;
  // Request time only: reading the session compares its expiry with `Date.now()` (BUG-004).
  await connection();
  const query = await searchParams;
  const result = await getOrgContext({ slug });
  if (!result.ok) return <VenueUnavailable />;
  const { ctx } = result;
  if (!ctx.permissions.has("tables.view")) return <NoAccess />;

  const resolved = await resolveVenueLocation(ctx.org.id, query);
  if (!resolved.ok) return <VenueUnavailable />;
  const { reachable, current } = resolved;
  if (!current) return <NoLocation />;

  const [areas, tables] = await Promise.all([
    listAreas({ orgId: ctx.org.id, locationId: current.id }),
    listTables({ orgId: ctx.org.id, locationId: current.id }),
  ]);
  for (const read of [areas, tables]) {
    if (!read.ok) return read.error.code === "forbidden" ? <NoAccess /> : <VenueUnavailable />;
  }
  if (!areas.ok || !tables.ok) return <VenueUnavailable />;

  return (
    <FreshOnReturn>
      <FloorPlanScreen
        slug={ctx.org.slug}
        orgId={ctx.org.id}
        locationId={current.id}
        locationName={current.name}
        locations={reachable}
        areas={areas.data.areas}
        tables={tables.data.tables}
        canManage={ctx.permissions.has("tables.manage")}
        maxTables={ctx.package ? ctx.package.max_tables : 0}
        upgrade={getUpgradeAccess(ctx.permissions.has("billing.manage"), await getLocale())}
      />
    </FreshOnReturn>
  );
}

export default function FloorPage(props: Props) {
  return (
    <Suspense fallback={<VenueLoading />}>
      <Floor {...props} />
    </Suspense>
  );
}
