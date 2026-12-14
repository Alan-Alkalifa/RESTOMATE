"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useState } from "react";
import { formatMoney } from "@/components/i18n/format";
import { useI18n } from "@/components/i18n/provider";
import { errorMessageKey } from "@/components/shell/action-error";
import { LOCATION_PARAM } from "@/components/shell/location-param";
import { Badge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button-variants";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input, Select } from "@/components/ui/field";
import { Icon } from "@/components/ui/icons";
import { OfflineBar } from "@/components/ui/offline-bar";
import { ToastProvider, useToast } from "@/components/ui/toast";
import { setMenuSoldOut } from "@/lib/actions/menu/actions";
import type { LocationMenu, MenuData } from "@/lib/actions/menu/read";
import { itemState, msUntilMidnight, type ItemState, type Row } from "../_lib/availability";
import { groupMenu } from "../_lib/list";
import { OverrideDialog } from "./override-dialog";
import { useMenuLive } from "./use-menu-live";

export type AvailabilityScreenProps = {
  slug: string;
  orgId: string;
  /** The locations this member reaches. */
  locations: { id: string; name: string }[];
  locationId: string;
  timezone: string;
  menu: MenuData;
  location: LocationMenu;
  /** `menu.manage`: price and visibility. */
  canManage: boolean;
  /** `menu.manage` or `pos.use`: sold out today. */
  canSellOut: boolean;
};

export function AvailabilityScreen(props: AvailabilityScreenProps) {
  const { t } = useI18n();
  return (
    <ToastProvider dismissLabel={t("common.dismiss")}>
      <Content {...props} />
    </ToastProvider>
  );
}

type Editing = { itemId: string; name: string; row: Row; hasPrice: boolean };

/** Sold out ends at the location's midnight, and a sleeping tab may have missed changes. */
function useRefreshWhenStale(timezone: string) {
  const router = useRouter();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const atMidnight = () => {
      // A second late, so the server's date has certainly turned.
      timer = setTimeout(
        () => {
          router.refresh();
          atMidnight();
        },
        msUntilMidnight(timezone) + 1000,
      );
    };
    const focus = () => router.refresh();
    atMidnight();
    window.addEventListener("focus", focus);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", focus);
    };
  }, [router, timezone]);
}

function Content({
  slug,
  orgId,
  locations,
  locationId,
  timezone,
  menu,
  location,
  canManage,
  canSellOut,
}: AvailabilityScreenProps) {
  const { t } = useI18n();
  const router = useRouter();
  const toast = useToast();
  const reconnecting = useMenuLive(locationId);
  useRefreshWhenStale(timezone);
  const base = `/app/${encodeURIComponent(slug)}/menu`;

  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  // A dialog left open would still hold what it was opened with (BUG-020).
  useLayoutEffect(
    () => () => {
      setEditing(null);
    },
    [],
  );

  const groups = groupMenu(menu.categories, menu.items, query, "all", (tag) =>
    t(`menu.tag.${tag}`),
  ).filter((g) => g.items.length > 0);

  async function sellOut(itemId: string, row: Row, name: string) {
    const key = row.variantId ?? itemId;
    if (busy) return;
    setBusy(key);
    const soldOut = !row.soldOut;
    try {
      const result = await setMenuSoldOut({
        orgId,
        locationId,
        itemId,
        ...(row.variantId ? { variantId: row.variantId } : {}),
        soldOut,
      });
      if (result.ok) {
        toast.show({
          tone: "success",
          title: t(soldOut ? "menu.here.marked_sold_out" : "menu.here.back_on_sale", { name }),
        });
      } else toast.show({ tone: "error", title: t(errorMessageKey(result.error)) });
      router.refresh();
    } catch {
      toast.show({ tone: "error", title: t("error.unavailable") });
    }
    setBusy(null);
  }

  /** One item's or variant's price, visibility, sold out, and the buttons. */
  function line(state: ItemState, itemId: string, row: Row, name: string) {
    const variant = row.variantId !== undefined;
    const hasPrice = variant || state.variants.length === 0;
    // A variant can't be put back on sale while its whole item is sold out.
    const soldWithItem = variant && state.soldOut;
    const key = row.variantId ?? itemId;
    return (
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex min-w-52 flex-1 flex-col gap-1">
          <span className="font-medium break-words text-text">{row.name}</span>
          <div className="flex flex-wrap items-center gap-2 text-body-sm text-text-secondary">
            {hasPrice && (
              <>
                <span className="text-body font-medium tabular-nums text-text">
                  {formatMoney(row.price)}
                </span>
                {row.priceOverridden ? (
                  <>
                    <Badge tone="info" icon={<Icon name="pencil" size={14} />}>
                      {t("menu.here.price_changed")}
                    </Badge>
                    <span>{t("menu.here.menu_price", { price: formatMoney(row.menuPrice) })}</span>
                  </>
                ) : (
                  <Badge tone="neutral" icon={<Icon name="link" size={14} />}>
                    {t("menu.here.price_inherited")}
                  </Badge>
                )}
              </>
            )}
            {row.hidden && (
              <Badge tone="warning" icon={<Icon name="pencil" size={14} />}>
                {t("menu.here.hidden")}
              </Badge>
            )}
            {!row.hidden && (
              <Badge tone="neutral" icon={<Icon name="link" size={14} />}>
                {t("menu.here.shown")}
              </Badge>
            )}
            {row.soldOut && (
              <Badge tone="danger" icon={<Icon name="warning" size={14} />}>
                {t("menu.here.sold_out")}
              </Badge>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {canSellOut && !soldWithItem && (
            <button
              type="button"
              aria-pressed={row.soldOut}
              aria-busy={busy === key || undefined}
              aria-label={t("menu.here.sold_out_label", { name })}
              onClick={() => void sellOut(itemId, row, name)}
              className={buttonClasses({
                variant: row.soldOut ? "soft" : "outline",
                size: "md",
              })}
            >
              {t(row.soldOut ? "menu.here.sell_again" : "menu.here.mark_sold_out")}
            </button>
          )}
          {canManage && (
            <button
              type="button"
              aria-label={t("menu.here.change_label", { name })}
              onClick={() => setEditing({ itemId, name, row, hasPrice })}
              className={buttonClasses({ variant: "ghost", size: "md" })}
            >
              {t("menu.here.change")}
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <OfflineBar
        online={!reconnecting}
        offlineMessage={t("menu.list.reconnecting")}
        backOnlineMessage={t("common.offline.back_online")}
      />
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-h1 text-text">{t("menu.here.title")}</h1>
          <p className="text-body text-text-secondary">{t("menu.here.subtitle")}</p>
        </div>
        <Link href={base} className={buttonClasses({ variant: "outline" })}>
          {t("menu.editor.back")}
        </Link>
      </header>

      <div className="flex flex-wrap items-end gap-3">
        {locations.length > 1 && (
          <div className="min-w-48">
            <Field label={t("admin.location.label")}>
              <Select
                value={locationId}
                onChange={(e) =>
                  router.push(`${base}/availability?${LOCATION_PARAM}=${e.target.value}`)
                }
              >
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        )}
        <div className="min-w-60 flex-1">
          <Field label={t("menu.list.search")}>
            <Input
              type="search"
              value={query}
              autoComplete="off"
              placeholder={t("menu.list.search_placeholder")}
              onChange={(e) => setQuery(e.target.value)}
            />
          </Field>
        </div>
      </div>

      {groups.length === 0 ? (
        <EmptyState
          title={t(query.trim() ? "menu.list.no_match.title" : "menu.here.empty.title")}
          description={t(
            query.trim() ? "menu.list.no_match.description" : "menu.here.empty.description",
          )}
        />
      ) : (
        groups.map(({ category, items }) => (
          <section key={category.id} className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-h4 break-words text-text">{category.name}</h2>
              {!category.isActive && (
                <Badge tone="neutral-muted">{t("menu.list.category_hidden")}</Badge>
              )}
            </div>
            <ul
              aria-label={t("menu.list.items_of", { name: category.name })}
              className="overflow-hidden rounded-lg border border-border bg-surface shadow-xs"
            >
              {items.map((item) => {
                const state = itemState(item, location);
                return (
                  <li
                    key={item.id}
                    className="flex flex-col gap-2 border-t border-border px-4 py-3 first:border-t-0 [contain-intrinsic-size:auto_5rem] [content-visibility:auto]"
                  >
                    {line(state, item.id, state, item.name)}
                    {!item.isPublished && (
                      <p className="text-body-sm text-text-muted">{t("menu.here.draft")}</p>
                    )}
                    {state.variants.length > 0 && (
                      <ul className="flex flex-col gap-2 border-l-2 border-border pl-3">
                        {state.variants.map((v) => (
                          <li key={v.variantId}>
                            {line(state, item.id, v, `${item.name}, ${v.name}`)}
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}

      {editing && (
        <OverrideDialog
          orgId={orgId}
          locationId={locationId}
          {...editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            toast.show({ tone: "success", title: t("menu.here.saved", { name: editing.name }) });
            router.refresh();
          }}
        />
      )}
    </div>
  );
}
