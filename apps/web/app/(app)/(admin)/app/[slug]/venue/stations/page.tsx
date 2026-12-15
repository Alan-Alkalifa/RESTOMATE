import { connection } from "next/server";
import { Suspense } from "react";
import { NoAccess } from "@/components/shell/notices";
import { getMenu } from "@/lib/actions/menu/read";
import { listCategoryStations, listStations } from "@/lib/actions/venue/stations";
import { getOrgContext } from "@/lib/auth";
import { FreshOnReturn } from "../_components/fresh-on-return";
import { NoLocation } from "../_components/no-location";
import { VenueLoading, VenueUnavailable } from "../_components/states";
import { StationsScreen } from "../_components/stations-screen";
import { resolveVenueLocation, type VenueSearch } from "../_lib/location";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<VenueSearch>;
};

/** Kitchen stations of one location and which menu categories each prepares. */
async function Stations({ params, searchParams }: Props) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  // Request time only: reading the session compares its expiry with `Date.now()` (BUG-004).
  await connection();
  const result = await getOrgContext({ slug });
  if (!result.ok) return <VenueUnavailable />;
  const { ctx } = result;
  const canManage = ctx.permissions.has("menu.manage") || ctx.permissions.has("settings.manage");
  if (!canManage && !ctx.permissions.has("kitchen.view")) return <NoAccess />;

  const resolved = await resolveVenueLocation(ctx.org.id, query);
  if (!resolved.ok) return <VenueUnavailable />;
  const { reachable, current } = resolved;
  if (!current) return <NoLocation />;

  const ids = { orgId: ctx.org.id, locationId: current.id };
  const [stations, routes, menu] = await Promise.all([
    listStations(ids),
    listCategoryStations(ids),
    getMenu({ orgId: ctx.org.id }),
  ]);
  if (!stations.ok || !routes.ok || !menu.ok) {
    const forbidden = [stations, routes, menu].some((r) => !r.ok && r.error.code === "forbidden");
    return forbidden ? <NoAccess /> : <VenueUnavailable />;
  }

  return (
    <FreshOnReturn>
      <StationsScreen
        // A change of location starts the screen afresh.
        key={current.id}
        slug={ctx.org.slug}
        orgId={ctx.org.id}
        locationId={current.id}
        locationName={current.name}
        locations={reachable}
        stations={stations.data.stations}
        routes={routes.data.categories}
        categories={menu.data.categories.map(({ id, name }) => ({ id, name }))}
        canManage={canManage}
      />
    </FreshOnReturn>
  );
}

export default function StationsPage(props: Props) {
  return (
    <Suspense fallback={<VenueLoading />}>
      <Stations {...props} />
    </Suspense>
  );
}
