import { connection } from "next/server";
import { Suspense } from "react";
import { NoAccess } from "@/components/shell/notices";
import { getMenu } from "@/lib/actions/menu/read";
import { MENU_IMAGE_BUCKET } from "@/lib/actions/menu/image";
import { listLocations } from "@/lib/actions/organization/actions";
import { getOrgContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { FreshOnReturn } from "../venue/_components/fresh-on-return";
import { VenueLoading, VenueUnavailable } from "../venue/_components/states";
import { MenuScreen } from "./_components/menu-screen";

type Props = { params: Promise<{ slug: string }> };

/** The organization's menu. Every active member may read it; `menu.manage` changes it. */
async function Menu({ params }: Props) {
  const { slug } = await params;
  // Request time only: reading the session compares its expiry with `Date.now()` (BUG-004).
  await connection();
  const result = await getOrgContext({ slug });
  if (!result.ok) return <VenueUnavailable />;
  const { ctx } = result;

  const [menu, locations] = await Promise.all([
    getMenu({ orgId: ctx.org.id }),
    listLocations({ orgId: ctx.org.id }),
  ]);
  if (!menu.ok) return menu.error.code === "forbidden" ? <NoAccess /> : <VenueUnavailable />;

  const bucket = (await createClient()).storage.from(MENU_IMAGE_BUCKET);
  const images = Object.fromEntries(
    menu.data.items.flatMap((item) =>
      item.imagePath ? [[item.id, bucket.getPublicUrl(item.imagePath).data.publicUrl]] : [],
    ),
  );

  return (
    <FreshOnReturn>
      <MenuScreen
        slug={ctx.org.slug}
        orgId={ctx.org.id}
        locationId={(locations.ok && locations.data.locations[0]?.id) || null}
        menu={menu.data}
        images={images}
        canManage={ctx.permissions.has("menu.manage")}
      />
    </FreshOnReturn>
  );
}

export default function MenuPage(props: Props) {
  return (
    <Suspense fallback={<VenueLoading />}>
      <Menu {...props} />
    </Suspense>
  );
}
