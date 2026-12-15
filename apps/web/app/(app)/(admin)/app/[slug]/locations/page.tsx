import { connection } from "next/server";
import { Suspense } from "react";
import { getLocale } from "@/components/i18n/server";
import { NoAccess } from "@/components/shell/notices";
import { getUpgradeAccess } from "@/components/shell/upgrade-access";
import { listManagedLocations } from "@/lib/actions/locations/actions";
import { getOrgContext } from "@/lib/auth";
import { FreshOnReturn } from "../venue/_components/fresh-on-return";
import { LocationsLoading, LocationsUnavailable } from "./_components/states";
import { LocationsScreen } from "./_components/locations-screen";

/** Locations: list, add, edit, deactivate and reactivate. */
async function Locations({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  // Request time only: reading the session compares its expiry with `Date.now()` (BUG-004).
  await connection();
  const result = await getOrgContext({ slug });
  // The layout already refused every other answer. A member without the permission sees a notice
  // inside the shell, never a 404 (auth.md).
  if (!result.ok) return <LocationsUnavailable />;
  const { ctx } = result;
  if (!ctx.permissions.has("locations.manage")) return <NoAccess />;

  const locations = await listManagedLocations({ orgId: ctx.org.id });
  if (!locations.ok) return <LocationsUnavailable />;

  return (
    <FreshOnReturn>
      <LocationsScreen
        orgId={ctx.org.id}
        locations={locations.data.locations}
        maxLocations={ctx.package ? ctx.package.max_locations : 0}
        upgrade={getUpgradeAccess(ctx.permissions.has("billing.manage"), await getLocale())}
      />
    </FreshOnReturn>
  );
}

export default function LocationsPage({ params }: { params: Promise<{ slug: string }> }) {
  return (
    <Suspense fallback={<LocationsLoading />}>
      <Locations params={params} />
    </Suspense>
  );
}
