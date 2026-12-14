"use client";

import { Reorder, useDragControls } from "motion/react";
import Link from "next/link";
import { memo, type ComponentPropsWithoutRef, type ReactNode } from "react";
import { formatMoney } from "@/components/i18n/format";
import { useI18n } from "@/components/i18n/provider";
import { Badge } from "@/components/ui/badge";
import { Button, IconButton } from "@/components/ui/button";
import { buttonClasses, type ButtonVariant } from "@/components/ui/button-variants";
import { cn } from "@/components/ui/cn";
import { Icon } from "@/components/ui/icons";
import type { MenuCategory, MenuItem } from "@/lib/actions/menu/read";
import { priceRange } from "../_lib/list";

export type ItemActions = {
  move: (item: MenuItem, by: -1 | 1) => void;
  dragStart: (item: MenuItem, event: React.PointerEvent) => void;
  publish: (item: MenuItem, published: boolean) => void;
  archive: (item: MenuItem) => void;
  restore: (item: MenuItem) => void;
};

/**
 * Touch and mouse drag from the grip only, so the page still scrolls under a finger. The move
 * buttons are the keyboard and screen-reader way to do the same.
 */
function Grip({ title, onStart }: { title: string; onStart: (event: React.PointerEvent) => void }) {
  return (
    <span
      aria-hidden="true"
      title={title}
      onPointerDown={onStart}
      className="flex size-11 shrink-0 cursor-grab touch-none select-none items-center justify-center rounded-md text-text-muted active:cursor-grabbing"
    >
      <Icon name="grip" />
    </span>
  );
}

/**
 * A plain button in the shared styles. `Button` animates and measures itself, which adds up to
 * seconds once a long menu is open.
 */
function RowButton({
  variant = "outline",
  busy = false,
  className,
  onClick,
  ...rest
}: ComponentPropsWithoutRef<"button"> & { variant?: ButtonVariant; busy?: boolean }) {
  return (
    <button
      type="button"
      className={buttonClasses({ variant, size: "md", className })}
      // `aria-disabled` while busy, so focus stays on the button.
      aria-disabled={busy || undefined}
      aria-busy={busy || undefined}
      onClick={busy ? undefined : onClick}
      {...rest}
    />
  );
}

function MoveButtons({
  id,
  name,
  first,
  last,
  onMove,
}: {
  id: string;
  name: string;
  first: boolean;
  last: boolean;
  onMove: (by: -1 | 1) => void;
}) {
  const { t } = useI18n();
  return (
    <>
      <IconButton
        label={t("menu.list.move_up", { name })}
        icon={<Icon name="chevronUp" />}
        data-move={`${id}:-1`}
        disabled={first}
        onClick={() => onMove(-1)}
      />
      <IconButton
        label={t("menu.list.move_down", { name })}
        icon={<Icon name="chevronDown" />}
        data-move={`${id}:1`}
        disabled={last}
        onClick={() => onMove(1)}
      />
    </>
  );
}

type ItemRowProps = {
  item: MenuItem;
  imageUrl: string | undefined;
  first: boolean;
  last: boolean;
  canManage: boolean;
  canReorder: boolean;
  editHref: string;
  busy: boolean;
  actions: ItemActions;
};

/** One item. Memoized: in a long menu, one change must not redraw every row. */
export const ItemRow = memo(function ItemRow({
  item,
  imageUrl,
  first,
  last,
  canManage,
  canReorder,
  editHref,
  busy,
  actions,
}: ItemRowProps) {
  const { t } = useI18n();
  const [low, high] = priceRange(item);
  const archived = item.archivedAt !== null;

  return (
    <li
      data-item={item.id}
      data-category={item.categoryId}
      // Rows out of view are not laid out or painted, which keeps a long menu quick on a tablet.
      className="flex flex-wrap items-center gap-3 border-t border-border bg-surface px-3 py-2 [contain-intrinsic-size:auto_4.5rem] [content-visibility:auto]"
    >
      {canReorder && (
        <Grip
          title={t("menu.list.drag", { name: item.name })}
          onStart={(event) => actions.dragStart(item, event)}
        />
      )}
      {imageUrl ? (
        // A public Storage URL; the image optimizer is not configured for it.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={imageUrl}
          alt=""
          width={48}
          height={48}
          loading="lazy"
          decoding="async"
          draggable={false}
          className="size-12 shrink-0 rounded-md object-cover"
        />
      ) : (
        <span aria-hidden="true" className="size-12 shrink-0 rounded-md bg-surface-muted" />
      )}
      <div className="flex min-w-40 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium break-words text-text">{item.name}</span>
          <Badge tone={archived ? "neutral-muted" : item.isPublished ? "success" : "neutral"}>
            {t(
              archived
                ? "menu.list.status.archived"
                : item.isPublished
                  ? "menu.list.status.published"
                  : "menu.list.status.draft",
            )}
          </Badge>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-body-sm text-text-secondary">
          <span className="tabular-nums">
            {low === high ? formatMoney(low) : `${formatMoney(low)} – ${formatMoney(high)}`}
          </span>
          {item.dietaryTags.map((tag) => (
            <Badge key={tag} tone="neutral" dot={false}>
              {t(`menu.tag.${tag}`)}
            </Badge>
          ))}
        </div>
      </div>
      {canManage && (
        <div className="flex flex-wrap items-center justify-end gap-1">
          {canReorder &&
            ([-1, 1] as const).map((by) => (
              <RowButton
                key={by}
                variant="ghost"
                className="w-control-md px-0!"
                data-move={`${item.id}:${by}`}
                disabled={by === -1 ? first : last}
                aria-label={t(by === -1 ? "menu.list.move_up" : "menu.list.move_down", {
                  name: item.name,
                })}
                onClick={() => actions.move(item, by)}
              >
                <Icon name={by === -1 ? "chevronUp" : "chevronDown"} />
              </RowButton>
            ))}
          <Link
            href={editHref}
            prefetch={false}
            aria-label={t("menu.list.edit_label", { name: item.name })}
            className={buttonClasses({ variant: "outline", size: "md" })}
          >
            {t("menu.list.edit")}
          </Link>
          {archived ? (
            <RowButton
              busy={busy}
              aria-label={t("menu.list.restore_label", { name: item.name })}
              onClick={() => actions.restore(item)}
            >
              {t("menu.list.restore")}
            </RowButton>
          ) : (
            <>
              <RowButton
                busy={busy}
                className={cn(busy && "opacity-60")}
                aria-label={t(
                  item.isPublished ? "menu.list.unpublish_label" : "menu.list.publish_label",
                  { name: item.name },
                )}
                onClick={() => actions.publish(item, !item.isPublished)}
              >
                {t(item.isPublished ? "menu.list.unpublish" : "menu.list.publish")}
              </RowButton>
              <RowButton
                variant="ghost"
                aria-label={t("menu.list.archive_label", { name: item.name })}
                onClick={() => actions.archive(item)}
              >
                {t("menu.list.archive")}
              </RowButton>
            </>
          )}
        </div>
      )}
    </li>
  );
});

/** One category: its header (fold, move) and, when open, whatever it holds. */
export function CategorySection({
  category,
  count,
  open,
  first,
  last,
  canReorder,
  onToggle,
  onEdit,
  onMove,
  onDragEnd,
  children,
}: {
  category: MenuCategory;
  count: number;
  open: boolean;
  first: boolean;
  last: boolean;
  canReorder: boolean;
  onToggle: () => void;
  /** Absent for a member who can't change the menu. */
  onEdit?: () => void;
  onMove: (by: -1 | 1) => void;
  onDragEnd: () => void;
  children: ReactNode;
}) {
  const { t, number } = useI18n();
  const controls = useDragControls();
  const panel = `category-${category.id}`;
  const content = (
    <>
      <div className="flex flex-wrap items-center gap-2 px-3 py-2">
        {canReorder && (
          <Grip
            title={t("menu.list.drag", { name: category.name })}
            onStart={(event) => controls.start(event)}
          />
        )}
        <h2 className="min-w-40 flex-1">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={open ? panel : undefined}
            onClick={onToggle}
            className="flex min-h-11 w-full items-center gap-2 text-left text-h4 text-text"
          >
            <span className="flex shrink-0">
              <Icon name={open ? "chevronDown" : "chevronRight"} size={20} />
            </span>
            <span className="break-words">{category.name}</span>
            <span className="text-body-sm font-normal text-text-secondary">
              {t("menu.list.count", { count: number(count) })}
            </span>
          </button>
        </h2>
        {!category.isActive && <Badge tone="neutral-muted">{t("menu.list.category_hidden")}</Badge>}
        {onEdit && (
          <Button
            variant="ghost"
            aria-label={t("menu.category.edit_label", { name: category.name })}
            onClick={onEdit}
          >
            {t("menu.category.edit_short")}
          </Button>
        )}
        {canReorder && (
          <MoveButtons
            id={category.id}
            name={category.name}
            first={first}
            last={last}
            onMove={onMove}
          />
        )}
      </div>
      {open && <div id={panel}>{children}</div>}
    </>
  );
  const className = "overflow-hidden rounded-lg border border-border bg-surface shadow-xs";

  if (!canReorder) return <li className={className}>{content}</li>;
  return (
    <Reorder.Item
      as="li"
      value={category.id}
      dragListener={false}
      dragControls={controls}
      onDragEnd={onDragEnd}
      className={className}
    >
      {content}
    </Reorder.Item>
  );
}
