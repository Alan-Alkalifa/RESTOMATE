"use client";

import { Reorder, useDragControls } from "motion/react";
import { usePathname, useRouter } from "next/navigation";
import { type FormEvent, useLayoutEffect, useRef, useState, useTransition } from "react";
import { useI18n } from "@/components/i18n/provider";
import { errorMessageKey, fieldMessageKey } from "@/components/shell/action-error";
import { LOCATION_PARAM } from "@/components/shell/location-param";
import { Badge } from "@/components/ui/badge";
import { Button, IconButton } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input, Select } from "@/components/ui/field";
import { Icon } from "@/components/ui/icons";
import { ToastProvider, useToast } from "@/components/ui/toast";
import { createArea, reorderAreas, setAreaActive } from "@/lib/actions/venue/actions";
import type { Area } from "@/lib/actions/venue/read";
import { AREAS_PER_LOCATION, createAreaSchema } from "@/lib/actions/venue/schemas";
import { messages } from "@/messages";
import { VenueNav } from "./venue-nav";
import { moveItem, sameOrder } from "../_lib/order";
import { DisableAreaDialog, RenameAreaDialog } from "./area-dialogs";

export type AreasScreenProps = {
  slug: string;
  orgId: string;
  locationId: string;
  locationName: string;
  /** The locations this member can reach (active only), for the picker. */
  locations: { id: string; name: string }[];
  areas: Area[];
  /** `tables.manage`. Without it the list is read-only. */
  canManage: boolean;
};

export function AreasScreen(props: AreasScreenProps) {
  const { t } = useI18n();
  return (
    <ToastProvider dismissLabel={t("common.dismiss")}>
      <AreasContent {...props} />
    </ToastProvider>
  );
}

function AreasContent({
  slug,
  orgId,
  locationId,
  locationName,
  locations,
  areas,
  canManage,
}: AreasScreenProps) {
  const { t, number } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const toast = useToast();
  const ids = { orgId, locationId };
  const atLimit = areas.length >= AREAS_PER_LOCATION;

  // A new list from the server (after any change) starts the list afresh.
  const signature = areas.map((a) => `${a.id}:${a.name}:${a.isActive}`).join("|");

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-h1 text-text">{t("venue.screen.title")}</h1>
          <p className="text-body text-text-secondary">
            {t("venue.screen.subtitle", { location: locationName })}
          </p>
        </div>
        {locations.length > 1 && (
          <div className="w-full max-w-xs">
            <Field label={t("venue.screen.location")}>
              <Select
                value={locationId}
                onChange={(e) => router.push(`${pathname}?${LOCATION_PARAM}=${e.target.value}`)}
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
      </header>

      <VenueNav slug={slug} showQr={canManage} />

      {canManage ? (
        <AddAreaForm
          key={`add-${signature}`}
          ids={ids}
          disabled={atLimit}
          onDone={() => {
            toast.show({ tone: "success", title: t("venue.areas.created") });
            router.refresh();
          }}
        />
      ) : (
        <p className="text-body-sm text-text-secondary">{t("venue.areas.view_only")}</p>
      )}

      <p className="text-body-sm text-text-secondary">
        {t("venue.areas.count", { count: number(areas.length), max: number(AREAS_PER_LOCATION) })}
      </p>

      {areas.length === 0 ? (
        <EmptyState
          title={t("venue.areas.empty.title")}
          description={t("venue.areas.empty.description")}
        />
      ) : (
        <AreasList key={`list-${signature}`} ids={ids} areas={areas} canManage={canManage} />
      )}
    </div>
  );
}

function AddAreaForm({
  ids,
  disabled,
  onDone,
}: {
  ids: { orgId: string; locationId: string };
  disabled: boolean;
  onDone: () => void;
}) {
  const { t } = useI18n();
  const [pending, startTransition] = useTransition();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | undefined>();

  function submit(event: FormEvent) {
    event.preventDefault();
    if (pending || disabled) return;
    const input = { ...ids, name };
    const parsed = createAreaSchema.safeParse(input);
    if (!parsed.success) {
      const key = parsed.error.issues.find((i) => i.path[0] === "name")?.message ?? "";
      setError(key in messages.en ? t(key) : t("error.validation"));
      return;
    }
    setError(undefined);
    startTransition(async () => {
      try {
        const result = await createArea(input);
        if (result.ok) {
          setName("");
          return onDone();
        }
        const key = fieldMessageKey(result.error, "name");
        setError(t(key ?? errorMessageKey(result.error)));
      } catch {
        setError(t("error.unavailable"));
      }
    });
  }

  return (
    <form
      method="post"
      onSubmit={submit}
      noValidate
      className="flex flex-wrap items-start gap-3 max-sm:flex-col"
    >
      <div className="min-w-0 flex-1 max-sm:w-full">
        <Field label={t("venue.areas.add.label")} error={error}>
          <Input
            name="name"
            autoComplete="off"
            placeholder={t("venue.areas.add.placeholder")}
            disabled={disabled}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
      </div>
      <Button
        type="submit"
        loading={pending}
        disabled={disabled}
        className="sm:mt-[calc(1.25rem+0.375rem)] max-sm:w-full"
      >
        {t("venue.areas.add.submit")}
      </Button>
    </form>
  );
}

type Busy = { kind: "rename" | "disable"; area: Area } | null;

function AreasList({
  ids,
  areas,
  canManage,
}: {
  ids: { orgId: string; locationId: string };
  areas: Area[];
  canManage: boolean;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const toast = useToast();
  const byId = new Map(areas.map((a) => [a.id, a]));
  const serverOrder = areas.map((a) => a.id);
  const [order, setOrder] = useState<string[]>(serverOrder);
  const latest = useRef(order);
  // The props stay old until the list is re-read, so what was saved is tracked here (BUG-017).
  const sent = useRef(serverOrder);
  const saved = useRef(serverOrder);
  const [saving, startSaving] = useTransition();
  const [announcement, setAnnouncement] = useState("");
  const [dialog, setDialog] = useState<Busy>(null);
  // A dialog left open would still hold what it was opened with (BUG-020).
  useLayoutEffect(
    () => () => {
      setDialog(null);
    },
    [],
  );
  const [toggling, setToggling] = useState<string | null>(null);

  function change(next: string[]) {
    latest.current = next;
    setOrder(next);
  }

  /** After a failed save: back to what was last saved, unless a newer move will decide. */
  function putBack(failed: string[]) {
    if (sent.current !== failed) return;
    sent.current = saved.current;
    change(saved.current);
  }

  /**
   * The whole order in one call. Next runs Server Actions one at a time, so the last move wins.
   * A refusal puts the list back as the server has it.
   */
  function save(next: string[]) {
    if (sameOrder(next, sent.current)) return;
    sent.current = next;
    startSaving(async () => {
      try {
        const result = await reorderAreas({ ...ids, areaIds: next });
        if (result.ok) {
          saved.current = next;
          router.refresh();
          return;
        }
        toast.show({ tone: "error", title: t(errorMessageKey(result.error)) });
        putBack(next);
        // The list changed under us: show what is true now.
        router.refresh();
      } catch {
        toast.show({ tone: "error", title: t("error.unavailable") });
        putBack(next);
      }
    });
  }

  /** Keyboard and button path: move one place, say where it went, save. */
  function move(id: string, by: -1 | 1) {
    const from = latest.current.indexOf(id);
    const to = from + by;
    if (from < 0 || to < 0 || to >= latest.current.length) return;
    const next = moveItem(latest.current, from, to);
    change(next);
    setAnnouncement(
      t("venue.areas.moved", {
        name: byId.get(id)?.name ?? "",
        position: to + 1,
        total: next.length,
      }),
    );
    save(next);
  }

  function toggle(area: Area) {
    if (area.isActive) return setDialog({ kind: "disable", area });
    setToggling(area.id);
    void setAreaActive({ ...ids, areaId: area.id, active: true })
      .then((result) => {
        if (result.ok) {
          toast.show({ tone: "success", title: t("venue.areas.enabled") });
          router.refresh();
        } else {
          toast.show({ tone: "error", title: t(errorMessageKey(result.error)) });
          router.refresh();
        }
      })
      .catch(() => toast.show({ tone: "error", title: t("error.unavailable") }))
      .finally(() => setToggling(null));
  }

  function done(messageKey: string) {
    setDialog(null);
    toast.show({ tone: "success", title: t(messageKey) });
    router.refresh();
  }

  return (
    <>
      <Reorder.Group
        as="ul"
        axis="y"
        values={order}
        onReorder={change}
        aria-label={t("venue.areas.list")}
        className="flex flex-col gap-2"
      >
        {order.map((id, index) => {
          const area = byId.get(id);
          if (!area) return null;
          return (
            <AreaRow
              key={id}
              area={area}
              index={index}
              total={order.length}
              canManage={canManage}
              busy={toggling === id}
              onMove={(by) => move(id, by)}
              onDragEnd={() => save(latest.current)}
              onRename={() => setDialog({ kind: "rename", area })}
              onToggle={() => toggle(area)}
            />
          );
        })}
      </Reorder.Group>

      <p className="text-body-sm text-text-secondary" aria-hidden={!saving}>
        {saving ? t("venue.areas.saving") : ""}
      </p>
      {/* Announces moves and saves to a screen reader without moving focus. */}
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>

      {dialog?.kind === "rename" && (
        <RenameAreaDialog
          ids={ids}
          area={dialog.area}
          onClose={() => setDialog(null)}
          onDone={() => done("venue.areas.renamed")}
        />
      )}
      {dialog?.kind === "disable" && (
        <DisableAreaDialog
          ids={ids}
          area={dialog.area}
          onClose={() => setDialog(null)}
          onDone={() => done("venue.areas.disabled")}
        />
      )}
    </>
  );
}

function AreaRow({
  area,
  index,
  total,
  canManage,
  busy,
  onMove,
  onDragEnd,
  onRename,
  onToggle,
}: {
  area: Area;
  index: number;
  total: number;
  canManage: boolean;
  busy: boolean;
  onMove: (by: -1 | 1) => void;
  onDragEnd: () => void;
  onRename: () => void;
  onToggle: () => void;
}) {
  const { t } = useI18n();
  const controls = useDragControls();
  return (
    <Reorder.Item
      as="li"
      value={area.id}
      dragListener={false}
      dragControls={controls}
      onDragEnd={onDragEnd}
      className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-surface px-3 py-2 shadow-xs"
      whileDrag={{ scale: 1.01 }}
    >
      {canManage && (
        // Touch and mouse drag from the grip only, so the page still scrolls under a finger. The
        // buttons below are the keyboard and screen-reader way to do the same.
        <span
          aria-hidden="true"
          title={t("venue.areas.drag", { name: area.name })}
          onPointerDown={(event) => controls.start(event)}
          className="flex size-11 shrink-0 cursor-grab touch-none select-none items-center justify-center rounded-md text-text-muted active:cursor-grabbing"
        >
          <Icon name="grip" />
        </span>
      )}
      <div className="flex min-w-40 flex-1 items-center gap-3">
        <span className="truncate font-medium text-text">{area.name}</span>
        <Badge tone={area.isActive ? "success" : "neutral-muted"}>
          {t(area.isActive ? "venue.areas.status.active" : "venue.areas.status.inactive")}
        </Badge>
      </div>
      {canManage && (
        <div className="flex flex-wrap items-center justify-end gap-1">
          <IconButton
            label={t("venue.areas.move_up", { name: area.name })}
            icon={<Icon name="chevronUp" />}
            size="sm"
            disabled={index === 0}
            onClick={() => onMove(-1)}
          />
          <IconButton
            label={t("venue.areas.move_down", { name: area.name })}
            icon={<Icon name="chevronDown" />}
            size="sm"
            disabled={index === total - 1}
            onClick={() => onMove(1)}
          />
          <Button size="sm" variant="outline" onClick={onRename}>
            {t("venue.areas.rename")}
          </Button>
          <Button size="sm" variant="ghost" loading={busy} onClick={onToggle}>
            {t(area.isActive ? "venue.areas.disable" : "venue.areas.enable")}
          </Button>
        </div>
      )}
    </Reorder.Item>
  );
}
