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
import type { Station } from "@/lib/actions/venue/read";
import { createStationSchema, STATIONS_PER_LOCATION } from "@/lib/actions/venue/schemas";
import {
  createStation,
  reorderStations,
  setCategoryStation,
  setDefaultStation,
  setStationActive,
  type CategoryStation,
} from "@/lib/actions/venue/stations";
import { messages } from "@/messages";
import { moveItem, sameOrder } from "../_lib/order";
import { routedCount, routingOf } from "../_lib/stations";
import { DeactivateStationDialog, RenameStationDialog } from "./station-dialogs";
import { VenueNav } from "./venue-nav";

export type StationsScreenProps = {
  slug: string;
  orgId: string;
  locationId: string;
  locationName: string;
  /** The locations this member can reach (active only), for the picker. */
  locations: { id: string; name: string }[];
  stations: Station[];
  routes: CategoryStation[];
  /** The menu's categories, in order. */
  categories: { id: string; name: string }[];
  /** `menu.manage` or `settings.manage`. Without it everything is read-only. */
  canManage: boolean;
};

export function StationsScreen(props: StationsScreenProps) {
  const { t } = useI18n();
  return (
    <ToastProvider dismissLabel={t("common.dismiss")}>
      <Content {...props} />
    </ToastProvider>
  );
}

type Ids = { orgId: string; locationId: string };

function Content({
  slug,
  orgId,
  locationId,
  locationName,
  locations,
  stations,
  routes,
  categories,
  canManage,
}: StationsScreenProps) {
  const { t, number } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const toast = useToast();
  const ids = { orgId, locationId };
  const atLimit = stations.length >= STATIONS_PER_LOCATION;

  // A new list from the server (after any change) starts the list afresh.
  const signature = stations.map((s) => `${s.id}:${s.name}:${s.isActive}:${s.isDefault}`).join("|");
  const routing = categories.map((category) => ({
    category,
    route: routingOf(
      routes.find((r) => r.categoryId === category.id),
      stations,
    ),
  }));
  const unassigned = routing.filter(
    (r) => r.route.kind === "unassigned" || r.route.kind === "none",
  ).length;
  const fallback = stations.find((s) => s.isDefault);

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-h1 text-text">{t("venue.stations.title")}</h1>
          <p className="text-body text-text-secondary">
            {t("venue.stations.subtitle", { location: locationName })}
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

      <VenueNav slug={slug} showQr={false} />

      {canManage ? (
        <AddStationForm
          key={`add-${signature}`}
          ids={ids}
          disabled={atLimit}
          onDone={() => {
            toast.show({ tone: "success", title: t("venue.stations.created") });
            router.refresh();
          }}
        />
      ) : (
        <p className="text-body-sm text-text-secondary">{t("venue.stations.view_only")}</p>
      )}

      {stations.length === 0 ? (
        <EmptyState
          title={t("venue.stations.empty.title")}
          description={t("venue.stations.empty.description")}
        />
      ) : (
        <>
          <p className="text-body-sm text-text-secondary">
            {t("venue.stations.count", {
              count: number(stations.length),
              max: number(STATIONS_PER_LOCATION),
            })}
          </p>
          <StationList
            key={`list-${signature}`}
            ids={ids}
            stations={stations}
            routes={routes}
            categories={categories}
            canManage={canManage}
          />
        </>
      )}

      {categories.length > 0 && (
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-h3 text-text">{t("venue.stations.routing.title")}</h2>
            {unassigned > 0 && (
              <Badge tone="warning" icon={<Icon name="warning" size={14} />}>
                {t("venue.stations.routing.unassigned_count", { count: number(unassigned) })}
              </Badge>
            )}
          </div>
          <p className="text-body-sm text-text-secondary">{t("venue.stations.routing.help")}</p>
          <ul className="flex flex-col gap-2">
            {routing.map(({ category, route }) => (
              <CategoryRow
                key={category.id}
                ids={ids}
                category={category}
                route={route}
                stations={stations}
                fallbackName={fallback?.name ?? ""}
                canManage={canManage}
              />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function CategoryRow({
  ids,
  category,
  route,
  stations,
  fallbackName,
  canManage,
}: {
  ids: Ids;
  category: { id: string; name: string };
  route: ReturnType<typeof routingOf>;
  stations: Station[];
  fallbackName: string;
  canManage: boolean;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const toast = useToast();
  const set = route.kind === "routed" || route.kind === "off" ? route.station.id : "";
  // The choice just made, shown until the server's answer replaces it.
  const [chosen, setChosen] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();

  function assign(stationId: string) {
    setChosen(stationId);
    startSaving(async () => {
      try {
        const result = await setCategoryStation({
          ...ids,
          categoryId: category.id,
          stationId: stationId || null,
        });
        if (result.ok) {
          toast.show({
            tone: "success",
            title: t("venue.stations.routing.saved", { name: category.name }),
          });
        } else toast.show({ tone: "error", title: t(errorMessageKey(result.error)) });
        router.refresh();
      } catch {
        toast.show({ tone: "error", title: t("error.unavailable") });
      }
      setChosen(null);
    });
  }

  return (
    <li className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-surface px-4 py-3 shadow-xs">
      <div className="flex min-w-48 flex-1 flex-col items-start gap-1">
        <span className="font-medium break-words text-text">{category.name}</span>
        {route.kind === "unassigned" && (
          <Badge tone="warning" icon={<Icon name="warning" size={14} />}>
            {t("venue.stations.routing.unassigned", { fallback: route.fallback.name })}
          </Badge>
        )}
        {route.kind === "off" && (
          <Badge tone="warning" icon={<Icon name="warning" size={14} />}>
            {t("venue.stations.routing.off", {
              station: route.station.name,
              fallback: route.fallback.name,
            })}
          </Badge>
        )}
        {route.kind === "none" && (
          <Badge tone="warning" icon={<Icon name="warning" size={14} />}>
            {t("venue.stations.routing.none")}
          </Badge>
        )}
      </div>
      {route.kind !== "none" &&
        (canManage ? (
          <div className="w-full max-w-60">
            <Field label={t("venue.stations.routing.label", { name: category.name })} hideLabel>
              <Select
                value={chosen ?? set}
                disabled={saving}
                onChange={(e) => assign(e.target.value)}
              >
                <option value="">
                  {t("venue.stations.routing.default", { fallback: fallbackName })}
                </option>
                {stations
                  .filter((s) => s.isActive || s.id === set)
                  .map((s) => (
                    <option key={s.id} value={s.id} disabled={!s.isActive}>
                      {s.isActive ? s.name : t("venue.stations.off_option", { name: s.name })}
                    </option>
                  ))}
              </Select>
            </Field>
          </div>
        ) : (
          route.kind === "routed" && (
            <span className="text-body text-text-secondary">{route.station.name}</span>
          )
        ))}
    </li>
  );
}

function AddStationForm({
  ids,
  disabled,
  onDone,
}: {
  ids: Ids;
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
    const parsed = createStationSchema.safeParse(input);
    if (!parsed.success) {
      const key = parsed.error.issues.find((i) => i.path[0] === "name")?.message ?? "";
      setError(key in messages.en ? t(key) : t("error.validation"));
      return;
    }
    setError(undefined);
    startTransition(async () => {
      try {
        const result = await createStation(input);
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
        <Field
          label={t("venue.stations.add.label")}
          error={error}
          helper={disabled ? t("venue.station.limit") : undefined}
        >
          <Input
            autoComplete="off"
            placeholder={t("venue.stations.add.placeholder")}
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
        {t("venue.stations.add.submit")}
      </Button>
    </form>
  );
}

type Open = { kind: "rename" | "deactivate"; station: Station } | null;

function StationList({
  ids,
  stations,
  routes,
  categories,
  canManage,
}: {
  ids: Ids;
  stations: Station[];
  routes: CategoryStation[];
  categories: { id: string; name: string }[];
  canManage: boolean;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const toast = useToast();
  const byId = new Map(stations.map((s) => [s.id, s]));
  const serverOrder = stations.map((s) => s.id);
  const [order, setOrder] = useState<string[]>(serverOrder);
  const latest = useRef(order);
  const [saving, startSaving] = useTransition();
  const [announcement, setAnnouncement] = useState("");
  const [dialog, setDialog] = useState<Open>(null);
  // A dialog left open would still hold what it was opened with (BUG-020).
  useLayoutEffect(
    () => () => {
      setDialog(null);
    },
    [],
  );
  const [busy, setBusy] = useState<string | null>(null);
  const fallback = stations.find((s) => s.isDefault)?.name ?? "";

  function change(next: string[]) {
    latest.current = next;
    setOrder(next);
  }

  /** The whole order in one call. A refusal puts the list back as the server has it. */
  function save(next: string[]) {
    if (sameOrder(next, serverOrder)) return;
    startSaving(async () => {
      try {
        const result = await reorderStations({ ...ids, stationIds: next });
        if (!result.ok) {
          toast.show({ tone: "error", title: t(errorMessageKey(result.error)) });
          change(serverOrder);
        }
        router.refresh();
      } catch {
        toast.show({ tone: "error", title: t("error.unavailable") });
        change(serverOrder);
      }
    });
  }

  function move(id: string, by: -1 | 1) {
    const from = latest.current.indexOf(id);
    const to = from + by;
    if (from < 0 || to < 0 || to >= latest.current.length) return;
    const next = moveItem(latest.current, from, to);
    change(next);
    setAnnouncement(
      t("venue.stations.moved", {
        name: byId.get(id)?.name ?? "",
        position: to + 1,
        total: next.length,
      }),
    );
    save(next);
  }

  /** Make default and reactivate: one press, no question. */
  function run(station: Station, action: () => ReturnType<typeof setStationActive>, done: string) {
    setBusy(station.id);
    void action()
      .then((result) => {
        if (result.ok) {
          toast.show({ tone: "success", title: t(done, { name: station.name }) });
        } else toast.show({ tone: "error", title: t(errorMessageKey(result.error)) });
        router.refresh();
      })
      .catch(() => toast.show({ tone: "error", title: t("error.unavailable") }))
      .finally(() => setBusy(null));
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
        aria-label={t("venue.stations.list")}
        className="flex flex-col gap-2"
      >
        {order.map((id, index) => {
          const station = byId.get(id);
          if (!station) return null;
          return (
            <StationRow
              key={id}
              station={station}
              categories={routedCount(routes, id)}
              index={index}
              total={order.length}
              canManage={canManage}
              busy={busy === id}
              onMove={(by) => move(id, by)}
              onDragEnd={() => save(latest.current)}
              onRename={() => setDialog({ kind: "rename", station })}
              onDeactivate={() => setDialog({ kind: "deactivate", station })}
              onActivate={() =>
                run(
                  station,
                  () => setStationActive({ ...ids, stationId: id, active: true }),
                  "venue.stations.reactivated",
                )
              }
              onDefault={() =>
                run(
                  station,
                  () => setDefaultStation({ ...ids, stationId: id }),
                  "venue.stations.default_set",
                )
              }
            />
          );
        })}
      </Reorder.Group>

      <p className="text-body-sm text-text-secondary" aria-hidden={!saving}>
        {saving ? t("venue.stations.saving") : ""}
      </p>
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>

      {dialog?.kind === "rename" && (
        <RenameStationDialog
          ids={ids}
          station={dialog.station}
          onClose={() => setDialog(null)}
          onDone={() => done("venue.stations.renamed")}
        />
      )}
      {dialog?.kind === "deactivate" && (
        <DeactivateStationDialog
          ids={ids}
          station={dialog.station}
          fallback={fallback}
          categories={categories
            .filter((c) =>
              routes.some((r) => r.categoryId === c.id && r.routedStationId === dialog.station.id),
            )
            .map((c) => c.name)}
          onClose={() => setDialog(null)}
          onDone={() => done("venue.stations.deactivated")}
        />
      )}
    </>
  );
}

function StationRow({
  station,
  categories,
  index,
  total,
  canManage,
  busy,
  onMove,
  onDragEnd,
  onRename,
  onDeactivate,
  onActivate,
  onDefault,
}: {
  station: Station;
  /** How many categories are routed to it. */
  categories: number;
  index: number;
  total: number;
  canManage: boolean;
  busy: boolean;
  onMove: (by: -1 | 1) => void;
  onDragEnd: () => void;
  onRename: () => void;
  onDeactivate: () => void;
  onActivate: () => void;
  onDefault: () => void;
}) {
  const { t, number } = useI18n();
  const controls = useDragControls();
  const { name } = station;
  return (
    <Reorder.Item
      as="li"
      value={station.id}
      dragListener={false}
      dragControls={controls}
      onDragEnd={onDragEnd}
      className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-surface px-3 py-2 shadow-xs"
      whileDrag={{ scale: 1.01 }}
    >
      {canManage && (
        <span
          aria-hidden="true"
          title={t("venue.stations.drag", { name })}
          onPointerDown={(event) => controls.start(event)}
          className="flex size-11 shrink-0 cursor-grab touch-none select-none items-center justify-center rounded-md text-text-muted active:cursor-grabbing"
        >
          <Icon name="grip" />
        </span>
      )}
      <div className="flex min-w-48 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium break-words text-text">{name}</span>
          {station.isDefault && (
            <Badge tone="info" icon={<Icon name="check" size={14} />}>
              {t("venue.stations.default")}
            </Badge>
          )}
          {!station.isActive && <Badge tone="neutral-muted">{t("venue.stations.inactive")}</Badge>}
        </div>
        <p className="text-body-sm text-text-secondary">
          {t("venue.stations.routed_count", { count: number(categories) })}
        </p>
        {canManage && station.isDefault && (
          <p className="text-body-sm text-text-secondary">{t("venue.stations.default_help")}</p>
        )}
      </div>
      {canManage && (
        <div className="flex flex-wrap items-center justify-end gap-1">
          <IconButton
            label={t("venue.stations.move_up", { name })}
            icon={<Icon name="chevronUp" />}
            disabled={index === 0}
            onClick={() => onMove(-1)}
          />
          <IconButton
            label={t("venue.stations.move_down", { name })}
            icon={<Icon name="chevronDown" />}
            disabled={index === total - 1}
            onClick={() => onMove(1)}
          />
          <Button
            variant="outline"
            aria-label={t("venue.stations.rename_label", { name })}
            onClick={onRename}
          >
            {t("venue.stations.rename.submit_short")}
          </Button>
          {!station.isDefault && station.isActive && (
            <Button
              variant="outline"
              loading={busy}
              aria-label={t("venue.stations.make_default_label", { name })}
              onClick={onDefault}
            >
              {t("venue.stations.make_default")}
            </Button>
          )}
          {!station.isDefault && (
            <Button
              variant="ghost"
              loading={busy}
              aria-label={t(
                station.isActive
                  ? "venue.stations.deactivate_label"
                  : "venue.stations.reactivate_label",
                { name },
              )}
              onClick={station.isActive ? onDeactivate : onActivate}
            >
              {t(
                station.isActive ? "venue.stations.deactivate.short" : "venue.stations.reactivate",
              )}
            </Button>
          )}
        </div>
      )}
    </Reorder.Item>
  );
}
