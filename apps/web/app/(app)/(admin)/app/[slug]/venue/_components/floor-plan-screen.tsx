"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useLayoutEffect, useRef, useState, useTransition } from "react";
import { useI18n } from "@/components/i18n/provider";
import { errorMessageKey } from "@/components/shell/action-error";
import { LOCATION_PARAM } from "@/components/shell/location-param";
import { NO_UPGRADE, UpgradeNotice, type UpgradeAccess } from "@/components/shell/upgrade";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Select } from "@/components/ui/field";
import { ToastProvider, useToast } from "@/components/ui/toast";
import { saveTablePositions, setTableActive } from "@/lib/actions/venue/actions";
import type { Area, FloorTable } from "@/lib/actions/venue/read";
import {
  SHAPES,
  changesByArea,
  currentPose,
  emptyHistory,
  freeSpot,
  naturalSort,
  pendingChanges,
  record,
  redo,
  rotated,
  undo,
  type History,
  type Pose,
} from "../_lib/plan";
import { FloorCanvas } from "./floor-canvas";
import { DeactivateTableDialog, TABLE_LIMIT_KEY, TableDialog } from "./table-dialogs";
import { VenueNav } from "./venue-nav";

export type FloorPlanScreenProps = {
  slug: string;
  orgId: string;
  locationId: string;
  locationName: string;
  locations: { id: string; name: string }[];
  areas: Area[];
  tables: FloorTable[];
  /** `tables.manage`. Without it the plan can be looked at, not changed. */
  canManage: boolean;
  /** The package's table limit across the organization; `null` = unlimited. */
  maxTables: number | null;
  upgrade?: UpgradeAccess;
};

export function FloorPlanScreen(props: FloorPlanScreenProps) {
  const { t } = useI18n();
  return (
    <ToastProvider dismissLabel={t("common.dismiss")}>
      <FloorPlanContent {...props} />
    </ToastProvider>
  );
}

type Dialog = { kind: "add" } | { kind: "edit" | "deactivate"; table: FloorTable } | null;
type SaveState = "idle" | "saving" | "failed";
/** A new table the plan has not been read with yet. `id` is known once the server has answered. */
type Added = { key: number; id?: string; areaId: string; pose: Pose };
/** Arrow presses on one table within this time are one undo step. */
const NUDGE_MERGE_MS = 800;

function FloorPlanContent({
  slug,
  orgId,
  locationId,
  locationName,
  locations,
  areas,
  tables,
  canManage,
  maxTables,
  upgrade = NO_UPGRADE,
}: FloorPlanScreenProps) {
  const { t, number } = useI18n();
  const router = useRouter();
  const toast = useToast();
  const helpId = useId();
  const ids = { orgId, locationId };
  const [areaId, setAreaId] = useState(areas[0]?.id ?? "");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [history, setHistory] = useState<History>(emptyHistory);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();
  const [dialog, setDialog] = useState<Dialog>(null);
  // A dialog left open would still hold what it was opened with (BUG-020).
  useLayoutEffect(
    () => () => {
      setDialog(null);
    },
    [],
  );
  const [limitHit, setLimitHit] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const lastNudge = useRef<{ id: string; at: number } | null>(null);
  // The next table must not be placed on one that is saved but not yet on screen (BUG-027).
  const [added, setAdded] = useState<Added[]>([]);
  const addedCount = useRef(0);
  const [toggling, setToggling] = useState(false);

  const area = areas.find((a) => a.id === areaId) ?? areas[0];
  const overrides = history.present;
  const pending = pendingChanges(tables, overrides);
  const dirty = Object.keys(pending).length;
  const areaTables = naturalSort(tables.filter((tb) => tb.areaId === area?.id));
  const placed = areaTables.map((table) => ({ table, pose: currentPose(table, overrides) }));
  const selected = areaTables.find((tb) => tb.id === selectedId) ?? null;
  const selectedPose = selected ? currentPose(selected, overrides) : null;

  // Leaving with unsaved layout changes asks first.
  useEffect(() => {
    if (dirty === 0) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function change(next: Record<string, Pose>) {
    lastNudge.current = null;
    setSaveState("idle");
    setHistory((h) => record(h, next));
  }

  function move(id: string, pose: Pose, nudged: boolean) {
    const table = tables.find((tb) => tb.id === id);
    const next = { ...overrides, [id]: pose };
    setSaveState("idle");
    const now = Date.now();
    const merge =
      nudged && lastNudge.current?.id === id && now - lastNudge.current.at < NUDGE_MERGE_MS;
    if (merge) {
      // A run of arrow presses on one table is one step to undo.
      setHistory((h) => ({ ...h, present: next, future: [] }));
    } else {
      setHistory((h) => record(h, next));
    }
    lastNudge.current = nudged ? { id, at: now } : null;
    setAnnouncement(t("venue.floor.moved", { label: table?.label ?? "", x: pose.x, y: pose.y }));
  }

  function turn() {
    if (!selected || !selectedPose) return;
    change({ ...overrides, [selected.id]: rotated(selectedPose) });
  }

  function reshape(shape: Pose["shape"]) {
    if (!selected || !selectedPose || selectedPose.shape === shape) return;
    change({ ...overrides, [selected.id]: { ...selectedPose, shape } });
  }

  /** Every area with changes is one `saveTablePositions` call. A failure keeps the whole layout. */
  function save() {
    if (saving || dirty === 0) return;
    const groups = changesByArea(tables, overrides);
    setSaveState("saving");
    setSaveError(null);
    startSaving(async () => {
      try {
        for (const [groupArea, positions] of groups) {
          const result = await saveTablePositions({ ...ids, areaId: groupArea, positions });
          if (!result.ok) {
            setSaveState("failed");
            setSaveError(t(errorMessageKey(result.error)));
            // The plan changed under us: read what is true now. Our changes stay for another try.
            if (result.error.fieldErrors?.form?.includes("venue.table.position.stale")) {
              router.refresh();
            }
            return;
          }
        }
        setSaveState("idle");
        toast.show({ tone: "success", title: t("venue.floor.saved") });
        router.refresh();
      } catch {
        setSaveState("failed");
        setSaveError(t("error.unavailable"));
      }
    });
  }

  function reactivate(table: FloorTable) {
    setToggling(true);
    void setTableActive({ ...ids, tableId: table.id, active: true })
      .then((result) => {
        if (result.ok) {
          toast.show({ tone: "success", title: t("venue.table.reactivated") });
        } else {
          if (result.error.fieldErrors?.form?.includes(TABLE_LIMIT_KEY)) setLimitHit(true);
          toast.show({ tone: "error", title: t(errorMessageKey(result.error)) });
        }
        router.refresh();
      })
      .catch(() => toast.show({ tone: "error", title: t("error.unavailable") }))
      .finally(() => setToggling(false));
  }

  /** The poses taken in an area: the tables on screen and the ones just added. */
  function takenIn(target: string): Pose[] {
    const unread = added.filter((a) => !tables.some((tb) => tb.id === a.id));
    return [
      ...tables.filter((tb) => tb.areaId === target).map((tb) => currentPose(tb, overrides)),
      ...unread.filter((a) => a.areaId === target).map((a) => a.pose),
    ];
  }

  /** Keeps a place for a table being saved, until the answer says whether there is one. */
  function hold(target: string, pose: Pose) {
    const key = ++addedCount.current;
    setAdded((list) => [...list, { key, areaId: target, pose }]);
    return (id: string | null) =>
      setAdded((list) =>
        id === null
          ? list.filter((a) => a.key !== key)
          : list.map((a) => (a.key === key ? { ...a, id } : a)),
      );
  }

  function done(messageKey: string) {
    setDialog(null);
    toast.show({ tone: "success", title: t(messageKey) });
    router.refresh();
  }

  const status =
    saveState === "saving"
      ? t("venue.floor.status.saving")
      : saveState === "failed"
        ? t("venue.floor.status.failed")
        : dirty > 0
          ? t("venue.floor.status.dirty", { count: number(dirty) })
          : t("venue.floor.status.saved");

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-h1 text-text">{t("venue.floor.title")}</h1>
          <p className="text-body text-text-secondary">
            {t("venue.floor.subtitle", { location: locationName })}
          </p>
        </div>
        {locations.length > 1 && (
          <div className="w-full max-w-xs">
            <Field label={t("venue.screen.location")}>
              <Select
                value={locationId}
                disabled={dirty > 0}
                onChange={(e) =>
                  router.push(
                    `/app/${encodeURIComponent(slug)}/venue/floor?${LOCATION_PARAM}=${e.target.value}`,
                  )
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
      </header>

      <VenueNav slug={slug} showQr={canManage} />

      {areas.length === 0 || !area ? (
        <EmptyState
          title={t("venue.floor.no_areas.title")}
          description={t("venue.floor.no_areas.description")}
          action={
            <Link
              href={`/app/${encodeURIComponent(slug)}/venue?${LOCATION_PARAM}=${locationId}`}
              className="inline-flex min-h-11 items-center rounded-md border border-border-control bg-surface px-4 font-medium text-text hover:bg-dominant-50"
            >
              {t("venue.nav.areas")}
            </Link>
          }
        />
      ) : (
        <>
          <div role="group" aria-label={t("venue.floor.area")} className="flex flex-wrap gap-2">
            {areas.map((a) => (
              <button
                key={a.id}
                type="button"
                aria-pressed={a.id === area.id}
                onClick={() => {
                  setAreaId(a.id);
                  setSelectedId(null);
                }}
                className={
                  "inline-flex min-h-11 items-center gap-2 rounded-md border px-4 text-body font-medium " +
                  (a.id === area.id
                    ? "border-secondary-600 bg-primary text-on-primary"
                    : "border-border-control bg-surface text-text hover:bg-dominant-50")
                }
              >
                {a.name}
                {!a.isActive && (
                  <Badge tone="neutral-muted">{t("venue.areas.status.inactive")}</Badge>
                )}
              </button>
            ))}
          </div>

          {!area.isActive && (
            <p className="rounded-md bg-warning-50 p-3 text-body-sm text-warning-700">
              {t("venue.floor.area_disabled")}
            </p>
          )}

          {limitHit && maxTables !== null && (
            <UpgradeNotice limit="tables" max={maxTables} access={upgrade} />
          )}

          {canManage && (
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={() => setDialog({ kind: "add" })}>{t("venue.floor.add")}</Button>
              <Button
                variant="outline"
                disabled={history.past.length === 0}
                onClick={() => setHistory(undo)}
              >
                {t("venue.floor.undo")}
              </Button>
              <Button
                variant="outline"
                disabled={history.future.length === 0}
                onClick={() => setHistory(redo)}
              >
                {t("venue.floor.redo")}
              </Button>
              <Button
                onClick={save}
                loading={saving}
                disabled={dirty === 0 && saveState !== "failed"}
              >
                {t("venue.floor.save")}
              </Button>
              <p
                role="status"
                aria-live="polite"
                className={
                  "text-body-sm " +
                  (saveState === "failed" ? "text-danger-700" : "text-text-secondary")
                }
              >
                {status}
              </p>
            </div>
          )}

          {saveState === "failed" && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-danger-50 p-3 text-body-sm text-danger-700"
            >
              <span>{saveError ?? t("venue.floor.status.failed")}</span>
              <Button size="sm" variant="outline" onClick={save} loading={saving}>
                {t("venue.floor.retry")}
              </Button>
            </div>
          )}

          {areaTables.length === 0 ? (
            <EmptyState
              title={t("venue.floor.empty.title", { area: area.name })}
              description={t("venue.floor.empty.description")}
              action={
                canManage ? (
                  <Button onClick={() => setDialog({ kind: "add" })}>{t("venue.floor.add")}</Button>
                ) : undefined
              }
            />
          ) : (
            <div className="flex flex-col gap-3">
              <p id={helpId} className="text-body-sm text-text-secondary">
                {canManage ? t("venue.floor.canvas_help") : ""}
              </p>
              <FloorCanvas
                label={t("venue.floor.canvas", { area: area.name })}
                helpId={helpId}
                placed={placed}
                selectedId={selected?.id ?? null}
                canManage={canManage}
                onSelect={setSelectedId}
                onMove={move}
              />

              {canManage && (
                <div className="flex min-h-11 flex-wrap items-center gap-2">
                  {selected && selectedPose ? (
                    <>
                      <span className="text-body font-medium text-text">
                        {t("venue.floor.selected", { label: selected.label })}
                      </span>
                      <Button size="md" variant="outline" onClick={turn}>
                        {t("venue.floor.rotate")}
                      </Button>
                      <div role="group" aria-label={t("venue.floor.shape")} className="flex gap-1">
                        {SHAPES.map((s) => (
                          <Button
                            key={s}
                            size="md"
                            variant={selectedPose.shape === s ? "primary" : "outline"}
                            aria-pressed={selectedPose.shape === s}
                            onClick={() => reshape(s)}
                          >
                            {t(`venue.floor.shape.${s}`)}
                          </Button>
                        ))}
                      </div>
                      <Button
                        size="md"
                        variant="outline"
                        onClick={() => setDialog({ kind: "edit", table: selected })}
                      >
                        {t("venue.floor.edit")}
                      </Button>
                      {selected.isActive ? (
                        <Button
                          size="md"
                          variant="ghost"
                          onClick={() => setDialog({ kind: "deactivate", table: selected })}
                        >
                          {t("venue.floor.deactivate")}
                        </Button>
                      ) : (
                        <Button
                          size="md"
                          variant="outline"
                          loading={toggling}
                          onClick={() => reactivate(selected)}
                        >
                          {t("venue.floor.reactivate")}
                        </Button>
                      )}
                    </>
                  ) : (
                    <p className="text-body-sm text-text-secondary">
                      {t("venue.floor.select_hint")}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* Announces moves to a screen reader without moving focus. */}
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>

      {(dialog?.kind === "add" || dialog?.kind === "edit") && area && (
        <TableDialog
          ids={ids}
          areas={areas}
          areaId={area.id}
          table={dialog.kind === "edit" ? dialog.table : undefined}
          // The area can be changed in the dialog, so the place is worked out for the one chosen.
          placeAt={(target) => freeSpot(takenIn(target))}
          onPlace={hold}
          onClose={() => setDialog(null)}
          onDone={() =>
            done(dialog.kind === "edit" ? "venue.table.updated" : "venue.table.created")
          }
          onLimit={() => setLimitHit(true)}
        />
      )}
      {dialog?.kind === "deactivate" && (
        <DeactivateTableDialog
          ids={ids}
          table={dialog.table}
          onClose={() => setDialog(null)}
          onDone={() => {
            setSelectedId(null);
            done("venue.table.deactivated");
          }}
        />
      )}
    </div>
  );
}
