"use client";

import { useI18n } from "@/components/i18n/provider";
import { Checkbox } from "@/components/ui/field";
import type { LocationOption } from "../_lib/model";

/**
 * "All locations, including new ones", or a checklist of the locations the caller can reach; never
 * both, so the list is off while "all" is ticked. Names are text, ids are the values sent.
 */
export function LocationsPicker({
  locations,
  selected,
  onChange,
  all,
  onAllChange,
  error,
}: {
  locations: LocationOption[];
  selected: string[];
  onChange: (ids: string[]) => void;
  all: boolean;
  onAllChange: (all: boolean) => void;
  error?: string;
}) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-2">
      <Checkbox
        label={t("staff.screen.locations.all_option")}
        checked={all}
        onChange={(e) => onAllChange(e.target.checked)}
      />
      {locations.length === 0 ? (
        <p className="text-body-sm text-text-secondary">{t("staff.screen.locations.empty")}</p>
      ) : (
        <fieldset className="flex flex-col" disabled={all}>
          <legend className="text-body-sm font-medium text-text">
            {t("staff.screen.col.locations")}
          </legend>
          {locations.map((l) => (
            <Checkbox
              key={l.id}
              label={l.name}
              checked={!all && selected.includes(l.id)}
              onChange={(e) =>
                onChange(
                  e.target.checked ? [...selected, l.id] : selected.filter((x) => x !== l.id),
                )
              }
            />
          ))}
        </fieldset>
      )}
      {error && (
        <p role="alert" className="text-body-sm text-danger-700">
          {error}
        </p>
      )}
    </div>
  );
}
