import { connection } from "next/server";
import { Suspense } from "react";
import { NoAccess } from "@/components/shell/notices";
import { listAreas } from "@/lib/actions/venue/actions";
import { getOrgContext } from "@/lib/auth";
import { FreshOnReturn } from "./_components/fresh-on-return";
import { AreasScreen } from "./_components/areas-screen";
import { NoLocation } from "./_components/no-location";
import { resolveVenueLocation, type VenueSearch } from "./_lib/location";
import { VenueLoading, VenueUnavailable } from "./_components/states";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<VenueSearch>;
};

/** Areas of one location: the one in the URL (the shell's switcher sets it), else the first. */
async function Venue({ params, searchParams }: Props) {
  const { slug } = await params;
  // Request time only: reading the session compares its expiry with `Date.now()` (BUG-004).
  await connection();
  const query = await searchParams;
  const result = await getOrgContext({ slug });
  // The layout already refused every other answer. A member without the permission sees a notice
  // inside the shell, never a 404 (auth.md).
  if (!result.ok) return <VenueUnavailable />;
  const { ctx } = result;
  if (!ctx.permissions.has("tables.view")) return <NoAccess />;

  const resolved = await resolveVenueLocation(ctx.org.id, query);
  if (!resolved.ok) return <VenueUnavailable />;
  const { reachable, current } = resolved;
  if (!current) return <NoLocation />;

  const areas = await listAreas({ orgId: ctx.org.id, locationId: current.id });
  if (!areas.ok) return areas.error.code === "forbidden" ? <NoAccess /> : <VenueUnavailable />;

  return (
    <FreshOnReturn>
      <AreasScreen
        slug={ctx.org.slug}
        orgId={ctx.org.id}
        locationId={current.id}
        locationName={current.name}
        locations={reachable}
        areas={areas.data.areas}
        canManage={ctx.permissions.has("tables.manage")}
      />
    </FreshOnReturn>
  );
}

export default function VenuePage(props: Props) {
  return (
    <Suspense fallback={<VenueLoading />}>
      <Venue {...props} />
    </Suspense>
  );
}
