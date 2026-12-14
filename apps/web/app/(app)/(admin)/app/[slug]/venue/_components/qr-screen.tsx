"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLayoutEffect, useState, useTransition } from "react";
import { useI18n } from "@/components/i18n/provider";
import { PrintPortal } from "@/components/print/print-portal";
import { errorMessageKey } from "@/components/shell/action-error";
import { LOCATION_PARAM } from "@/components/shell/location-param";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Select } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { ToastProvider, useToast } from "@/components/ui/toast";
import { rotateTableQr } from "@/lib/actions/venue/actions";
import type { Area } from "@/lib/actions/venue/read";
import { naturalSort } from "../_lib/plan";
import { downloadBlob, qrFileName, qrPng, qrSvg } from "../_lib/qr";
import { QrImage } from "./qr-image";
import { CodeSheet, TableTents, type PrintCode } from "./qr-print";
import { VenueNav } from "./venue-nav";

export type QrCode = PrintCode & { areaId: string };

export type QrScreenProps = {
  slug: string;
  orgId: string;
  restaurant: string;
  locationId: string;
  locationName: string;
  locations: { id: string; name: string }[];
  areas: Area[];
  /** The active tables of the location with their payload URLs, built by the server. */
  codes: QrCode[];
};

export function QrScreen(props: QrScreenProps) {
  const { t } = useI18n();
  return (
    <ToastProvider dismissLabel={t("common.dismiss")}>
      <QrContent {...props} />
    </ToastProvider>
  );
}

type PrintJob = { id: number; layout: "sheet" | "tents"; tableIds: string[] };

function QrContent({
  slug,
  orgId,
  restaurant,
  locationId,
  locationName,
  locations,
  areas,
  codes,
}: QrScreenProps) {
  const { t, number } = useI18n();
  const router = useRouter();
  const toast = useToast();
  const [areaId, setAreaId] = useState("");
  const [rotating, setRotating] = useState<string | null>(null);
  // A dialog left open would still hold what it was opened with (BUG-020).
  useLayoutEffect(
    () => () => {
      setRotating(null);
    },
    [],
  );
  const [job, setJob] = useState<PrintJob | null>(null);

  const sorted = naturalSort(codes);
  const shown = areaId ? sorted.filter((c) => c.areaId === areaId) : sorted;
  // By id, so a table regenerated since the last print is never printed with its old code.
  const printing = job ? sorted.filter((c) => job.tableIds.includes(c.tableId)) : [];
  const codeLabel = (label: string) => t("venue.qr.code", { label });
  const rotatingCode = codes.find((c) => c.tableId === rotating);

  function print(layout: PrintJob["layout"], list: QrCode[]) {
    setJob((previous) => ({
      id: (previous?.id ?? 0) + 1,
      layout,
      tableIds: list.map((c) => c.tableId),
    }));
  }

  async function download(code: QrCode, extension: "png" | "svg") {
    try {
      const blob =
        extension === "png"
          ? await qrPng(code.url)
          : new Blob([qrSvg(code.url)], { type: "image/svg+xml" });
      downloadBlob(blob, qrFileName(code.label, extension));
    } catch {
      toast.show({ tone: "error", title: t("venue.qr.download_failed") });
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-h1 text-text">{t("venue.qr.title")}</h1>
          <p className="text-body text-text-secondary">
            {t("venue.qr.subtitle", { location: locationName })}
          </p>
        </div>
        {locations.length > 1 && (
          <div className="w-full max-w-xs">
            <Field label={t("venue.screen.location")}>
              <Select
                value={locationId}
                onChange={(e) =>
                  router.push(
                    `/app/${encodeURIComponent(slug)}/venue/qr?${LOCATION_PARAM}=${e.target.value}`,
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

      <VenueNav slug={slug} showQr />

      {codes.length === 0 ? (
        <EmptyState
          title={t("venue.qr.empty.title")}
          description={t("venue.qr.empty.description")}
          action={
            <Link
              href={`/app/${encodeURIComponent(slug)}/venue/floor?${LOCATION_PARAM}=${locationId}`}
              className="inline-flex min-h-11 items-center rounded-md border border-border-control bg-surface px-4 font-medium text-text hover:bg-dominant-50"
            >
              {t("venue.nav.floor")}
            </Link>
          }
        />
      ) : (
        <>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="w-full max-w-xs">
              <Field label={t("venue.qr.area")}>
                <Select value={areaId} onChange={(e) => setAreaId(e.target.value)}>
                  <option value="">{t("venue.qr.area_all")}</option>
                  {areas.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button disabled={shown.length === 0} onClick={() => print("sheet", shown)}>
                {t("venue.qr.print_sheet", { count: number(shown.length) })}
              </Button>
              <Button
                variant="outline"
                disabled={shown.length === 0}
                onClick={() => print("tents", shown)}
              >
                {t("venue.qr.print_tents")}
              </Button>
            </div>
          </div>

          {shown.length === 0 ? (
            <EmptyState
              title={t("venue.qr.empty_area.title")}
              description={t("venue.qr.empty_area.description")}
            />
          ) : (
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-4">
              {shown.map((code) => {
                const area = areas.find((a) => a.id === code.areaId);
                return (
                  <li
                    key={code.tableId}
                    className="flex flex-col items-center gap-3 rounded-lg border border-border bg-surface p-4"
                  >
                    <div className="flex flex-col items-center gap-1 text-center">
                      <h2 className="text-h3 break-all text-text">{code.label}</h2>
                      {area && <p className="text-body-sm text-text-secondary">{area.name}</p>}
                      {area && !area.isActive && (
                        <Badge tone="neutral-muted">{t("venue.qr.area_disabled")}</Badge>
                      )}
                    </div>
                    <QrImage url={code.url} label={codeLabel(code.label)} className="w-40" />
                    <div className="flex flex-wrap justify-center gap-2">
                      <Button
                        variant="outline"
                        aria-label={t("venue.qr.download_png", { label: code.label })}
                        onClick={() => void download(code, "png")}
                      >
                        PNG
                      </Button>
                      <Button
                        variant="outline"
                        aria-label={t("venue.qr.download_svg", { label: code.label })}
                        onClick={() => void download(code, "svg")}
                      >
                        SVG
                      </Button>
                      <Button
                        variant="ghost"
                        aria-label={t("venue.qr.regenerate_label", { label: code.label })}
                        onClick={() => setRotating(code.tableId)}
                      >
                        {t("venue.qr.regenerate")}
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      {rotatingCode && (
        <RotateDialog
          ids={{ orgId, locationId }}
          code={rotatingCode}
          onClose={() => setRotating(null)}
          onPrint={() => {
            setRotating(null);
            print("tents", [rotatingCode]);
          }}
        />
      )}

      {job && printing.length > 0 && (
        <PrintPortal key={job.id}>
          {job.layout === "sheet" ? (
            <CodeSheet codes={printing} codeLabel={codeLabel} />
          ) : (
            <TableTents codes={printing} restaurant={restaurant} codeLabel={codeLabel} />
          )}
        </PrintPortal>
      )}
    </div>
  );
}

/** Asks first, because the printed code dies with the old token; then shows the new code. */
function RotateDialog({
  ids,
  code,
  onClose,
  onPrint,
}: {
  ids: { orgId: string; locationId: string };
  code: QrCode;
  onClose: () => void;
  onPrint: () => void;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [oldUrl] = useState(code.url);
  const [rotated, setRotated] = useState(false);
  // The new URL arrives with the refreshed page; the old one is never shown as the new one.
  const ready = rotated && code.url !== oldUrl;

  function confirm() {
    if (pending) return;
    setError(null);
    startTransition(async () => {
      try {
        const result = await rotateTableQr({ ...ids, tableId: code.tableId });
        if (!result.ok) return setError(t(errorMessageKey(result.error)));
        setRotated(true);
        router.refresh();
      } catch {
        setError(t("error.unavailable"));
      }
    });
  }

  const title = rotated
    ? t("venue.qr.rotated.title", { label: code.label })
    : t("venue.qr.rotate.title", { label: code.label });

  return (
    <Modal
      open
      onClose={onClose}
      closeLabel={t("common.close")}
      title={title}
      description={rotated ? t("venue.qr.rotated.description") : t("venue.qr.rotate.description")}
      footer={
        rotated ? (
          <>
            <Button variant="ghost" onClick={onClose}>
              {t("common.close")}
            </Button>
            <Button disabled={!ready} onClick={onPrint}>
              {t("venue.qr.print_tent")}
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button variant="danger" loading={pending} onClick={confirm}>
              {t("venue.qr.rotate.submit")}
            </Button>
          </>
        )
      }
    >
      {error ? (
        <p role="alert" className="rounded-md bg-danger-50 p-3 text-body-sm text-danger-700">
          {error}
        </p>
      ) : ready ? (
        <QrImage
          url={code.url}
          label={t("venue.qr.code", { label: code.label })}
          className="mx-auto w-56"
        />
      ) : rotated ? (
        <p role="status" className="text-body-sm text-text-secondary">
          {t("common.loading")}
        </p>
      ) : (
        <span className="sr-only">{title}</span>
      )}
    </Modal>
  );
}
