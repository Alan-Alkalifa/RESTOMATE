"use client";

import { useSyncExternalStore } from "react";
import { useI18n } from "@/components/i18n/provider";
import { Select } from "@/components/ui/field";
import { isValidTimezone } from "@/lib/actions/organization/schemas";

/** Indonesian zones first (the contract's order), then the rest. */
const INDONESIA = [
  ["Asia/Jakarta", "onboarding.tz.wib"],
  ["Asia/Makassar", "onboarding.tz.wita"],
  ["Asia/Jayapura", "onboarding.tz.wit"],
] as const;

let otherZones: string[] | null = null;
function readOtherZones(): string[] {
  if (otherZones) return otherZones;
  const first = new Set<string>(INDONESIA.map(([zone]) => zone));
  const all =
    typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  otherZones = ["UTC", ...all].filter((zone) => !first.has(zone) && isValidTimezone(zone));
  return otherZones;
}
const noSubscribe = () => () => {};
const NO_ZONES: string[] = [];
/** The browser's list, after hydration (server and browser ICU lists can differ). */
function useOtherZones(): string[] {
  return useSyncExternalStore(noSubscribe, readOtherZones, () => NO_ZONES);
}

/** "11" or "11,5" (a percentage) to basis points as text. Anything else goes to the server as typed. */
export function percentToBps(raw: string): string {
  const text = raw.trim().replace(",", ".");
  if (text === "") return "";
  return /^\d+(\.\d{1,2})?$/.test(text) ? String(Math.round(Number(text) * 100)) : raw.trim();
}

/** Basis points (1100) to the percentage text a person types ("11"). */
export function bpsToPercent(bps: number): string {
  return String(bps / 100);
}

export function TimezoneSelect({
  name,
  value,
  onChange,
}: {
  name: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const { t } = useI18n();
  const others = useOtherZones();
  const known = INDONESIA.some(([zone]) => zone === value) || others.includes(value);
  return (
    <Select name={name} value={value} onChange={(event) => onChange(event.target.value)}>
      {INDONESIA.map(([zone, key]) => (
        <option key={zone} value={zone}>
          {t(key)}
        </option>
      ))}
      {/* Before the browser's list is known, keep the saved zone selectable. */}
      {!known && value !== "" ? <option value={value}>{value}</option> : null}
      {others.length > 0 ? (
        <optgroup label={t("onboarding.field.timezone_other")}>
          {others.map((zone) => (
            <option key={zone} value={zone}>
              {zone}
            </option>
          ))}
        </optgroup>
      ) : null}
    </Select>
  );
}
