import { connection } from "next/server";
import { Suspense } from "react";
import { NoAccess } from "@/components/shell/notices";
import { getLocationMenu, getMenu } from "@/lib/actions/menu/read";
import { listLocations } from "@/lib/actions/organization/actions";
import { getOrgContext } from "@/lib/auth";
import { FreshOnReturn } from "../../venue/_components/fresh-on-return";
import { resolveVenueLocation, type VenueSearch } from "../../venue/_lib/location";
import { VenueLoading, VenueUnavailable } from "../../venue/_components/states";
import { AvailabilityScreen } from "../_components/availability-screen";
import { NoLocation } from "../_components/no-location";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<VenueSearch> };

/** What one location sells: its prices, hidden items and sold out today. */
async function Availability({ params, searchParams }: Props) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  // Request time only: reading the session compares its expiry with `Date.now()` (BUG-004).
  await connection();
  const result = await getOrgContext({ slug });
  if (!result.ok) return <VenueUnavailable />;
  const { ctx } = result;
  const orgId = ctx.org.id;

  const location = await resolveVenueLocation(orgId, query);
  if (!location.ok) return <VenueUnavailable />;
  if (!location.current) return <NoLocation />;

  const [menu, here, locations] = await Promise.all([
    getMenu({ orgId }),
    getLocationMenu({ orgId, locationId: location.current.id }),
    listLocations({ orgId }),
  ]);
  if (!menu.ok || !here.ok || !locations.ok) {
    const forbidden = [menu, here].some((r) => !r.ok && r.error.code === "forbidden");
    return forbidden ? <NoAccess /> : <VenueUnavailable />;
  }
  const canManage = ctx.permissions.has("menu.manage");

  return (
    <FreshOnReturn>
      <AvailabilityScreen
        // A change of location starts the screen afresh.
        key={location.current.id}
        slug={ctx.org.slug}
        orgId={orgId}
        locations={location.reachable}
        locationId={location.current.id}
        timezone={
          locations.data.locations.find((l) => l.id === location.current?.id)?.timezone ?? "UTC"
        }
        menu={menu.data}
        location={here.data}
        canManage={canManage}
        canSellOut={canManage || ctx.permissions.has("pos.use")}
      />
    </FreshOnReturn>
  );
}

export default function AvailabilityPage(props: Props) {
  return (
    <Suspense fallback={<VenueLoading />}>
      <Availability {...props} />
    </Suspense>
  );
}
