"use client";

import { Reorder } from "motion/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useDeferredValue, useLayoutEffect, useMemo, useRef, useState, useTransition } from "react";
import { useI18n } from "@/components/i18n/provider";
import { errorMessageKey } from "@/components/shell/action-error";
import { Button } from "@/components/ui/button";
import { buttonClasses } from "@/components/ui/button-variants";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input, Select } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { OfflineBar } from "@/components/ui/offline-bar";
import { ToastProvider, useToast } from "@/components/ui/toast";
import { reorderMenu, setMenuItemArchived, setMenuItemPublished } from "@/lib/actions/menu/actions";
import type { MenuCategory, MenuData, MenuItem } from "@/lib/actions/menu/read";
import { moveItem, sameOrder } from "../../venue/_lib/order";
import { groupMenu, inOrder, LONG_MENU, type StatusFilter } from "../_lib/list";
import { CategoryDialog } from "./category-dialog";
import { CategorySection, ItemRow, type ItemActions } from "./menu-rows";
import { useMenuLive } from "./use-menu-live";

export type MenuScreenProps = {
  slug: string;
  orgId: string;
  /** Whose menu channel to listen on; `null` when the member reaches no location. */
  locationId: string | null;
  menu: MenuData;
  /** Public image URL by item id. */
  images: Record<string, string>;
  /** `menu.manage`. Without it the menu can be read, not changed. */
  canManage: boolean;
};

export function MenuScreen(props: MenuScreenProps) {
  const { t } = useI18n();
  return (
    <ToastProvider dismissLabel={t("common.dismiss")}>
      <MenuContent {...props} />
    </ToastProvider>
  );
}

/** How close to the top or bottom of the screen a drag starts scrolling, and how far per move. */
const DRAG_EDGE = 80;
const DRAG_STEP = 12;

type Order = { categories?: string[]; items: Record<string, string[]> };
const AS_SERVED: Order = { items: {} };
const STATUSES: StatusFilter[] = ["all", "published", "draft", "archived"];

function MenuContent({ slug, orgId, locationId, menu, images, canManage }: MenuScreenProps) {
  const { t, number } = useI18n();
  const router = useRouter();
  const toast = useToast();
  const reconnecting = useMenuLive(locationId);
  const base = `/app/${encodeURIComponent(slug)}/menu`;

  const [query, setQuery] = useState("");
  // Typing stays quick while a long list catches up.
  const search = useDeferredValue(query);
  const [status, setStatus] = useState<StatusFilter>("all");
  const [open, setOpen] = useState<Set<string>>(() => {
    const ids = menu.categories.map((c) => c.id);
    const live = menu.items.filter((i) => i.archivedAt === null).length;
    return new Set(live > LONG_MENU ? ids.slice(0, 1) : ids);
  });
  const [order, setOrder] = useState<Order>(AS_SERVED);
  const [seen, setSeen] = useState(menu);
  const [saving, startSaving] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const [archiving, setArchiving] = useState<MenuItem | null>(null);
  const [announcement, setAnnouncement] = useState("");
  // The category being edited; `"new"` adds one.
  const [editing, setEditing] = useState<MenuCategory | "new" | null>(null);
  // A dialog left open would still hold what it was opened with (BUG-020).
  useLayoutEffect(
    () => () => {
      setEditing(null);
      setArchiving(null);
    },
    [],
  );
  const refocus = useRef<string | null>(null);

  // A new menu from the server is the truth, unless our own order is still being saved.
  if (seen !== menu && !saving) {
    setSeen(menu);
    setOrder(AS_SERVED);
  }

  const categories = useMemo(
    () => inOrder(menu.categories, order.categories),
    [menu.categories, order.categories],
  );
  const items = useMemo(() => {
    const at = new Map<string, number>();
    for (const ids of Object.values(order.items)) ids.forEach((id, i) => at.set(id, i));
    if (at.size === 0) return menu.items;
    return [...menu.items].sort(
      (a, b) => (at.get(a.id) ?? a.sortOrder) - (at.get(b.id) ?? b.sortOrder),
    );
  }, [menu.items, order.items]);

  const groups = useMemo(
    () => groupMenu(categories, items, search, status, (tag) => t(`menu.tag.${tag}`)),
    [categories, items, search, status, t],
  );

  const narrowed = search.trim() !== "" || status !== "all";
  // Part of a list can't be put in order.
  const canReorder = canManage && !narrowed;
  const shownCount = groups.reduce((sum, g) => sum + g.items.length, 0);

  // Moving a row can take the focus with it: put it back on the button that was pressed.
  useLayoutEffect(() => {
    const target = refocus.current;
    if (!target) return;
    refocus.current = null;
    const [id, by] = [target.slice(0, target.lastIndexOf(":")), target.endsWith(":-1") ? -1 : 1];
    const pick = (step: number) =>
      document.querySelector<HTMLButtonElement>(`[data-move="${id}:${step}"]:not(:disabled)`);
    (pick(by) ?? pick(-by))?.focus();
  }, [order]);

  /** One whole list in its new order. A refusal shows the server's order again. */
  function save(kind: "categories" | "items", ids: string[]) {
    startSaving(async () => {
      try {
        const result = await reorderMenu({ orgId, kind, ids });
        if (!result.ok) {
          toast.show({ tone: "error", title: t(errorMessageKey(result.error)) });
          setOrder(AS_SERVED);
        }
      } catch {
        toast.show({ tone: "error", title: t("error.unavailable") });
        setOrder(AS_SERVED);
      }
      router.refresh();
    });
  }

  function announce(name: string, position: number, total: number) {
    setAnnouncement(t("menu.list.moved", { name, position, total }));
  }

  const categoryIds = categories.map((c) => c.id);
  const itemIds = (categoryId: string) =>
    items.filter((i) => i.categoryId === categoryId && i.archivedAt === null).map((i) => i.id);

  function moveCategory(id: string, name: string, by: -1 | 1) {
    const from = categoryIds.indexOf(id);
    const to = from + by;
    if (from < 0 || to < 0 || to >= categoryIds.length) return;
    const next = moveItem(categoryIds, from, to);
    refocus.current = `${id}:${by}`;
    setOrder((o) => ({ ...o, categories: next }));
    announce(name, to + 1, next.length);
    save("categories", next);
  }

  function changeItem(
    item: MenuItem,
    run: () => ReturnType<typeof setMenuItemPublished>,
    done: string,
  ) {
    setBusy(item.id);
    void run()
      .then((result) => {
        if (result.ok) toast.show({ tone: "success", title: t(done, { name: item.name }) });
        else toast.show({ tone: "error", title: t(errorMessageKey(result.error)) });
        router.refresh();
      })
      .catch(() => toast.show({ tone: "error", title: t("error.unavailable") }))
      .finally(() => setBusy(null));
  }

  /** Follows the pointer: the row under it gives up its place once its middle is passed. */
  function startDrag(item: MenuItem) {
    const served = itemIds(item.categoryId);
    let next = served;
    const move = (event: PointerEvent) => {
      // Near an edge of the screen the page scrolls along.
      if (event.clientY < DRAG_EDGE) window.scrollBy(0, -DRAG_STEP);
      else if (event.clientY > window.innerHeight - DRAG_EDGE) window.scrollBy(0, DRAG_STEP);
      const row = document
        .elementFromPoint(event.clientX, event.clientY)
        ?.closest<HTMLElement>("[data-item]");
      if (!row || row.dataset.category !== item.categoryId) return;
      const from = next.indexOf(item.id);
      const to = next.indexOf(row.dataset.item ?? "");
      if (from < 0 || to < 0 || from === to) return;
      const box = row.getBoundingClientRect();
      const middle = box.top + box.height / 2;
      if (from < to ? event.clientY < middle : event.clientY > middle) return;
      next = moveItem(next, from, to);
      setOrder((o) => ({ ...o, items: { ...o.items, [item.categoryId]: next } }));
    };
    const end = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      if (!sameOrder(next, served)) save("items", next);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  }

  const handlers: ItemActions = {
    move(item, by) {
      const ids = itemIds(item.categoryId);
      const from = ids.indexOf(item.id);
      const to = from + by;
      if (from < 0 || to < 0 || to >= ids.length) return;
      const next = moveItem(ids, from, to);
      refocus.current = `${item.id}:${by}`;
      setOrder((o) => ({ ...o, items: { ...o.items, [item.categoryId]: next } }));
      announce(item.name, to + 1, next.length);
      save("items", next);
    },
    dragStart(item, event) {
      event.preventDefault();
      startDrag(item);
    },
    publish(item, published) {
      changeItem(
        item,
        () => setMenuItemPublished({ orgId, id: item.id, published }),
        published ? "menu.list.published" : "menu.list.unpublished",
      );
    },
    archive: setArchiving,
    restore(item) {
      changeItem(
        item,
        () => setMenuItemArchived({ orgId, id: item.id, archived: false }),
        "menu.list.restored",
      );
    },
  };
  // The rows get one object for the life of the screen, so memoized rows stay put.
  const latest = useRef(handlers);
  useLayoutEffect(() => {
    latest.current = handlers;
  });
  const [actions] = useState<ItemActions>(() => ({
    move: (item, by) => latest.current.move(item, by),
    dragStart: (item, event) => latest.current.dragStart(item, event),
    publish: (item, published) => latest.current.publish(item, published),
    archive: (item) => latest.current.archive(item),
    restore: (item) => latest.current.restore(item),
  }));

  const rows = groups.map((group, index) => {
    const { category } = group;
    // A search shows what it found, folded or not.
    const isOpen = search.trim() !== "" || open.has(category.id);
    const list = group.items.map((item, i) => (
      <ItemRow
        key={item.id}
        item={item}
        imageUrl={images[item.id]}
        first={i === 0}
        last={i === group.items.length - 1}
        canManage={canManage}
        canReorder={canReorder}
        editHref={`${base}/items/${item.id}`}
        busy={busy === item.id}
        actions={actions}
      />
    ));
    return (
      <CategorySection
        key={category.id}
        category={category}
        count={group.total}
        open={isOpen}
        first={index === 0}
        last={index === groups.length - 1}
        canReorder={canReorder}
        onToggle={() =>
          setOpen((current) => {
            const next = new Set(current);
            if (!next.delete(category.id)) next.add(category.id);
            return next;
          })
        }
        onEdit={canManage ? () => setEditing(category) : undefined}
        onMove={(by) => moveCategory(category.id, category.name, by)}
        onDragEnd={() => {
          const served = menu.categories.map((c) => c.id);
          if (!sameOrder(categoryIds, served)) save("categories", categoryIds);
        }}
      >
        {group.items.length === 0 ? (
          <p className="border-t border-border px-4 py-3 text-body-sm text-text-secondary">
            {t("menu.list.category_empty")}
          </p>
        ) : (
          <ul aria-label={t("menu.list.items_of", { name: category.name })}>{list}</ul>
        )}
      </CategorySection>
    );
  });

  return (
    <div className="flex flex-col gap-6">
      <OfflineBar
        online={!reconnecting}
        offlineMessage={t("menu.list.reconnecting")}
        backOnlineMessage={t("common.offline.back_online")}
      />
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-h1 text-text">{t("menu.list.title")}</h1>
          <p className="text-body text-text-secondary">{t("menu.list.subtitle")}</p>
        </div>
        {menu.categories.length > 0 && (
          <div className="flex flex-wrap gap-3">
            <Link href={`${base}/availability`} className={buttonClasses({ variant: "outline" })}>
              {t("menu.here.title")}
            </Link>
            {canManage && (
              <>
                <Button variant="outline" onClick={() => setEditing("new")}>
                  {t("menu.category.add")}
                </Button>
                <Link href={`${base}/items/new`} className={buttonClasses()}>
                  {t("menu.list.add_item")}
                </Link>
              </>
            )}
          </div>
        )}
      </header>

      {menu.categories.length === 0 ? (
        <EmptyState
          title={t("menu.list.empty.title")}
          description={t("menu.list.empty.description")}
          action={
            canManage ? (
              <Button onClick={() => setEditing("new")}>{t("menu.category.add_first")}</Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-3">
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
            <div className="w-44">
              <Field label={t("menu.list.filter")}>
                <Select value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)}>
                  {STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {t(`menu.list.filter.${s}`)}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <Button variant="outline" onClick={() => setOpen(new Set(categoryIds))}>
              {t("menu.list.expand_all")}
            </Button>
            <Button variant="outline" onClick={() => setOpen(new Set())}>
              {t("menu.list.collapse_all")}
            </Button>
          </div>

          <p role="status" className="text-body-sm text-text-secondary">
            {saving
              ? t("menu.list.saving")
              : narrowed
                ? t("menu.list.found", { count: number(shownCount) })
                : ""}
            {narrowed && canManage && !saving && ` ${t("menu.list.reorder_off")}`}
          </p>

          {groups.length === 0 ? (
            <EmptyState
              title={t("menu.list.no_match.title")}
              description={t("menu.list.no_match.description")}
            />
          ) : canReorder ? (
            <Reorder.Group
              as="ul"
              axis="y"
              values={groups.map((g) => g.category.id)}
              onReorder={(ids: string[]) => setOrder((o) => ({ ...o, categories: ids }))}
              aria-label={t("menu.list.categories")}
              className="flex flex-col gap-3"
            >
              {rows}
            </Reorder.Group>
          ) : (
            <ul aria-label={t("menu.list.categories")} className="flex flex-col gap-3">
              {rows}
            </ul>
          )}
        </>
      )}

      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>

      {editing && (
        <CategoryDialog
          orgId={orgId}
          category={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(id) => {
            const added = editing === "new";
            if (added) setOpen((current) => new Set(current).add(id));
            setEditing(null);
            toast.show({
              tone: "success",
              title: t(added ? "menu.category.created" : "menu.category.saved"),
            });
            router.refresh();
          }}
          onDeleted={() => {
            setEditing(null);
            toast.show({ tone: "success", title: t("menu.category.deleted") });
            router.refresh();
          }}
        />
      )}

      {archiving && (
        <ArchiveDialog
          orgId={orgId}
          item={archiving}
          onClose={() => setArchiving(null)}
          onDone={() => {
            setArchiving(null);
            toast.show({
              tone: "success",
              title: t("menu.list.archived_done", { name: archiving.name }),
            });
            router.refresh();
          }}
        />
      )}
    </div>
  );
}

function ArchiveDialog({
  orgId,
  item,
  onClose,
  onDone,
}: {
  orgId: string;
  item: MenuItem;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useI18n();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const title = t("menu.list.archive_dialog.title", { name: item.name });

  function confirm() {
    if (pending) return;
    setError(null);
    startTransition(async () => {
      try {
        const result = await setMenuItemArchived({ orgId, id: item.id, archived: true });
        if (result.ok) return onDone();
        setError(t(errorMessageKey(result.error)));
      } catch {
        setError(t("error.unavailable"));
      }
    });
  }

  return (
    <Modal
      open
      onClose={onClose}
      closeLabel={t("common.close")}
      title={title}
      description={t("menu.list.archive_dialog.description")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="danger" loading={pending} onClick={confirm}>
            {t("menu.list.archive_dialog.submit")}
          </Button>
        </>
      }
    >
      {error ? (
        <p role="alert" className="rounded-md bg-danger-50 p-3 text-body-sm text-danger-700">
          {error}
        </p>
      ) : (
        <span className="sr-only">{title}</span>
      )}
    </Modal>
  );
}
