import { connection } from "next/server";
import { Suspense } from "react";
import { NoAccess } from "@/components/shell/notices";
import { listAreas, listTableQrCodes } from "@/lib/actions/venue/actions";
import { getOrgContext } from "@/lib/auth";
import { FreshOnReturn } from "../_components/fresh-on-return";
import { NoLocation } from "../_components/no-location";
import { QrScreen } from "../_components/qr-screen";
import { VenueLoading, VenueUnavailable } from "../_components/states";
import { resolveVenueLocation, type VenueSearch } from "../_lib/location";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<VenueSearch>;
};

/** The QR codes of one location's tables, to download and print. */
async function Qr({ params, searchParams }: Props) {
  const { slug } = await params;
  // Request time only: reading the session compares its expiry with `Date.now()` (BUG-004).
  await connection();
  const query = await searchParams;
  const result = await getOrgContext({ slug });
  if (!result.ok) return <VenueUnavailable />;
  const { ctx } = result;
  // The codes let someone order for a table, so reading them takes `tables.manage` (venue.md §1).
  if (!ctx.permissions.has("tables.manage")) return <NoAccess />;

  const resolved = await resolveVenueLocation(ctx.org.id, query);
  if (!resolved.ok) return <VenueUnavailable />;
  const { reachable, current } = resolved;
  if (!current) return <NoLocation />;

  const [areas, codes] = await Promise.all([
    listAreas({ orgId: ctx.org.id, locationId: current.id }),
    listTableQrCodes({ orgId: ctx.org.id, locationId: current.id }),
  ]);
  for (const read of [areas, codes]) {
    if (!read.ok) return read.error.code === "forbidden" ? <NoAccess /> : <VenueUnavailable />;
  }
  if (!areas.ok || !codes.ok) return <VenueUnavailable />;

  return (
    <FreshOnReturn>
      <QrScreen
        key={current.id}
        slug={ctx.org.slug}
        orgId={ctx.org.id}
        restaurant={ctx.org.name}
        locationId={current.id}
        locationName={current.name}
        locations={reachable}
        areas={areas.data.areas}
        codes={codes.data.codes}
      />
    </FreshOnReturn>
  );
}

export default function QrPage(props: Props) {
  return (
    <Suspense fallback={<VenueLoading />}>
      <Qr {...props} />
    </Suspense>
  );
}
