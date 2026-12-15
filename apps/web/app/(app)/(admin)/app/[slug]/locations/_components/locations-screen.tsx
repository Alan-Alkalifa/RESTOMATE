"use client";

import { useRouter } from "next/navigation";
import { useLayoutEffect, useState, useTransition } from "react";
import { useI18n } from "@/components/i18n/provider";
import { NO_UPGRADE, UpgradeNotice, type UpgradeAccess } from "@/components/shell/upgrade";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, TBody, TD, THead, TH, TR } from "@/components/ui/table";
import { ToastProvider, useToast } from "@/components/ui/toast";
import { setLocationActive, type ManagedLocation } from "@/lib/actions/locations/actions";
import { activeCount, errorMessageKey } from "../_lib/model";
import { DeactivateDialog } from "./deactivate-dialog";
import { LocationDialog } from "./location-dialog";

export type LocationsScreenProps = {
  orgId: string;
  locations: ManagedLocation[];
  /** `null` = unlimited; 0 when the organization has no package. */
  maxLocations: number | null;
  /** Where to send someone who needs more locations. */
  upgrade?: UpgradeAccess;
};

export function LocationsScreen(props: LocationsScreenProps) {
  const { t } = useI18n();
  return (
    <ToastProvider dismissLabel={t("common.dismiss")}>
      <LocationsContent {...props} />
    </ToastProvider>
  );
}

type Dialog =
  | { kind: "create" }
  | { kind: "edit"; location: ManagedLocation }
  | { kind: "deactivate"; location: ManagedLocation }
  | null;

function LocationsContent({
  orgId,
  locations,
  maxLocations,
  upgrade = NO_UPGRADE,
}: LocationsScreenProps) {
  const { t, number } = useI18n();
  const router = useRouter();
  const toast = useToast();
  const [pending, startTransition] = useTransition();
  const [dialog, setDialog] = useState<Dialog>(null);
  // A dialog left open would still hold what it was opened with (BUG-020).
  useLayoutEffect(
    () => () => {
      setDialog(null);
    },
    [],
  );
  const [busyId, setBusyId] = useState<string | null>(null);

  const active = activeCount(locations);
  const atLimit = maxLocations !== null && active >= maxLocations;

  function done(messageKey: string) {
    setDialog(null);
    toast.show({ tone: "success", title: t(messageKey) });
    // The switcher in the shell reads the list again.
    router.refresh();
  }

  function reactivate(location: ManagedLocation) {
    setBusyId(location.id);
    startTransition(async () => {
      try {
        const result = await setLocationActive({
          orgId,
          locationId: location.id,
          active: true,
        });
        if (result.ok) {
          done("locations.screen.reactivated");
        } else {
          toast.show({ tone: "error", title: t(errorMessageKey(result.error)) });
          // The data may have moved on: show what is true now.
          router.refresh();
        }
      } catch {
        toast.show({ tone: "error", title: t("error.unavailable") });
      } finally {
        setBusyId(null);
      }
    });
  }

  const rates = (l: ManagedLocation) =>
    t("locations.screen.rates", {
      tax: number(l.taxBps / 100),
      service: number(l.serviceChargeBps / 100),
    });

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-h1 text-text">{t("locations.screen.title")}</h1>
          <p className="text-body text-text-secondary">
            {maxLocations === null
              ? t("locations.screen.subtitle_unlimited", { used: number(active) })
              : t("locations.screen.subtitle", { used: number(active), max: number(maxLocations) })}
          </p>
        </div>
        <Button disabled={atLimit} onClick={() => setDialog({ kind: "create" })}>
          {t("locations.screen.add")}
        </Button>
      </header>

      {atLimit && maxLocations !== null && (
        <UpgradeNotice limit="locations" max={maxLocations} access={upgrade} />
      )}

      {active === 1 && (
        <p className="text-body-sm text-text-secondary">{t("locations.screen.last_active_note")}</p>
      )}

      {locations.length === 0 ? (
        <EmptyState
          title={t("locations.screen.empty.title")}
          description={t("locations.screen.empty.description")}
          action={
            <Button disabled={atLimit} onClick={() => setDialog({ kind: "create" })}>
              {t("locations.screen.add")}
            </Button>
          }
        />
      ) : (
        <Table caption={t("locations.screen.caption")}>
          <THead>
            <TR className="max-md:hidden">
              <TH>{t("locations.screen.col.name")}</TH>
              <TH>{t("locations.screen.col.timezone")}</TH>
              <TH>{t("locations.screen.col.rates")}</TH>
              <TH>{t("locations.screen.col.status")}</TH>
              <TH>
                <span className="sr-only">{t("locations.screen.col.actions")}</span>
              </TH>
            </TR>
          </THead>
          <TBody>
            {locations.map((l) => {
              const onlyActive = l.isActive && active <= 1;
              return (
                <TR key={l.id}>
                  <TD label={t("locations.screen.col.name")}>
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate font-medium text-text">{l.name}</span>
                      <span className="truncate text-text-secondary">
                        {l.address ?? t("locations.screen.no_address")}
                      </span>
                    </div>
                  </TD>
                  <TD label={t("locations.screen.col.timezone")}>{l.timezone}</TD>
                  <TD label={t("locations.screen.col.rates")}>{rates(l)}</TD>
                  <TD label={t("locations.screen.col.status")}>
                    <Badge tone={l.isActive ? "success" : "neutral-muted"}>
                      {t(
                        l.isActive
                          ? "locations.screen.status.active"
                          : "locations.screen.status.inactive",
                      )}
                    </Badge>
                  </TD>
                  <TD className="md:text-right">
                    <div className="flex flex-wrap justify-end gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setDialog({ kind: "edit", location: l })}
                      >
                        {t("locations.screen.edit")}
                      </Button>
                      {l.isActive ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={onlyActive}
                          title={onlyActive ? t("locations.screen.last_active") : undefined}
                          onClick={() => setDialog({ kind: "deactivate", location: l })}
                        >
                          {t("locations.screen.deactivate")}
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          loading={pending && busyId === l.id}
                          disabled={atLimit}
                          onClick={() => reactivate(l)}
                        >
                          {t("locations.screen.reactivate")}
                        </Button>
                      )}
                    </div>
                  </TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      )}

      {dialog?.kind === "create" && (
        <LocationDialog
          orgId={orgId}
          onClose={() => setDialog(null)}
          onDone={() => done("locations.screen.created")}
        />
      )}
      {dialog?.kind === "edit" && (
        <LocationDialog
          key={dialog.location.id}
          orgId={orgId}
          location={dialog.location}
          onClose={() => setDialog(null)}
          onDone={() => done("locations.screen.saved")}
        />
      )}
      {dialog?.kind === "deactivate" && (
        <DeactivateDialog
          key={dialog.location.id}
          orgId={orgId}
          location={dialog.location}
          onClose={() => setDialog(null)}
          onDone={() => done("locations.screen.deactivated")}
        />
      )}
    </div>
  );
}
