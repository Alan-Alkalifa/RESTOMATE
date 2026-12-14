import { NoAccess } from "@/components/shell/notices";
import { MENU_IMAGE_BUCKET } from "@/lib/actions/menu/image";
import { getMenu } from "@/lib/actions/menu/read";
import { getOrgContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { FreshOnReturn } from "../../venue/_components/fresh-on-return";
import { VenueLoading, VenueUnavailable } from "../../venue/_components/states";
import { EditorEmpty } from "./editor-empty";
import { ItemEditor } from "./item-editor";

/** The editor's data: the item named in the URL, or a blank one in `categoryId`. */
export async function EditorPage({
  slug,
  itemId,
  categoryId,
}: {
  slug: string;
  itemId: string | null;
  categoryId?: string;
}) {
  const result = await getOrgContext({ slug });
  if (!result.ok) return <VenueUnavailable />;
  const { ctx } = result;
  if (!ctx.permissions.has("menu.manage")) return <NoAccess />;

  const menu = await getMenu({ orgId: ctx.org.id });
  if (!menu.ok) return menu.error.code === "forbidden" ? <NoAccess /> : <VenueUnavailable />;
  const { categories, items, groups } = menu.data;

  const item = itemId ? (items.find((i) => i.id === itemId) ?? null) : null;
  const listHref = `/app/${encodeURIComponent(ctx.org.slug)}/menu`;
  if (itemId && !item) return <EditorEmpty kind="not_found" listHref={listHref} />;
  if (categories.length === 0) return <EditorEmpty kind="no_category" listHref={listHref} />;

  const imageUrl = item?.imagePath
    ? (await createClient()).storage.from(MENU_IMAGE_BUCKET).getPublicUrl(item.imagePath).data
        .publicUrl
    : null;

  const groupUsage: Record<string, number> = {};
  for (const id of items.flatMap((i) => i.groupIds)) groupUsage[id] = (groupUsage[id] ?? 0) + 1;

  // Every visit starts from what the server has now, with no id kept from an earlier one (BUG-020).
  return (
    <FreshOnReturn fallback={<VenueLoading />}>
      <ItemEditor
        key={item?.id ?? "new"}
        slug={ctx.org.slug}
        orgId={ctx.org.id}
        item={item}
        categoryId={categories.find((c) => c.id === categoryId)?.id ?? categories[0].id}
        categories={categories}
        groups={groups}
        groupUsage={groupUsage}
        imageUrl={imageUrl}
      />
    </FreshOnReturn>
  );
}
