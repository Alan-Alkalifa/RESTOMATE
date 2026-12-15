"use client";

import { useState } from "react";
import { useI18n } from "@/components/i18n/provider";
import { useResetOnChange } from "@/components/shell/use-reset-on-change";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input } from "@/components/ui/field";
import { setTaxPresets } from "@/lib/actions/platform/settings/actions";
import {
  MAX_TAX_PRESETS,
  taxPresetsSchema,
  type TaxPreset,
} from "@/lib/actions/platform/settings/schemas";
import { SettingCard } from "./setting-card";
import { useSettingSave } from "./use-setting-save";

type Row = { key: number; name: string; rate: string; inclusive: boolean };

/** Basis points as the percent an admin types: 1100 is "11", 550 is "5.5". */
export const bpsToPercent = (bps: number) => String(bps / 100);

/**
 * A typed percent as basis points. Blank or unreadable is NaN, which the schema refuses with the
 * rate's own message. More than 2 decimals is refused too, rather than rounded without a word.
 */
export function percentToBps(text: string): number {
  const clean = text.trim().replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return Number.NaN;
  return Math.round(Number(clean) * 100);
}

let nextKey = 0;
const toRow = (p: TaxPreset): Row => ({
  key: nextKey++,
  name: p.name,
  rate: bpsToPercent(p.rateBps),
  inclusive: p.inclusive,
});

/** Tax presets: a row each, with a name, a rate in percent and whether the price includes tax. */
export function TaxSetting({ presets }: { presets: TaxPreset[] }) {
  const { t } = useI18n();
  const [rows, setRows] = useState<Row[]>(() => presets.map(toRow));
  const s = useSettingSave(taxPresetsSchema, setTaxPresets);
  useResetOnChange(JSON.stringify(presets), () => setRows(presets.map(toRow)));
  const change = (next: Row[]) => {
    setRows(next);
    s.touched();
  };
  const patch = (i: number, p: Partial<Row>) =>
    change(rows.map((r, n) => (n === i ? { ...r, ...p } : r)));
  const err = (field: string) => (s.fields[field] ? t(s.fields[field]) : undefined);

  return (
    <SettingCard
      id="setting-tax"
      title={t("platform.settings.tax.title")}
      onSubmit={() =>
        s.save({
          presets: rows.map((r) => ({
            name: r.name,
            rateBps: percentToBps(r.rate),
            inclusive: r.inclusive,
          })),
        })
      }
      pending={s.pending}
      saved={s.saved}
      formError={s.form}
      note={t("platform.settings.not_used")}
    >
      <p className="text-body-sm text-text-secondary">{t("platform.settings.tax.helper")}</p>
      {err("presets") ? (
        <p role="alert" className="text-body-sm text-danger-700">
          {err("presets")}
        </p>
      ) : null}
      {rows.length === 0 ? (
        <p className="text-body text-text-secondary">{t("platform.settings.tax.empty")}</p>
      ) : (
        <ul aria-label={t("platform.settings.tax.list")} className="flex flex-col gap-4">
          {rows.map((row, i) => (
            <li
              key={row.key}
              className="flex flex-col gap-3 rounded-md border border-border p-3 sm:flex-row sm:items-start"
            >
              <Field
                label={t("platform.settings.tax.name")}
                error={err(`presets.${i}.name`)}
                className="sm:flex-1"
              >
                <Input
                  value={row.name}
                  maxLength={120}
                  onChange={(e) => patch(i, { name: e.target.value })}
                />
              </Field>
              <Field
                label={t("platform.settings.tax.rate")}
                error={err(`presets.${i}.rateBps`)}
                className="sm:w-32"
              >
                <Input
                  inputMode="decimal"
                  value={row.rate}
                  onChange={(e) => patch(i, { rate: e.target.value })}
                />
              </Field>
              <div className="flex items-center justify-between gap-2 sm:pt-6">
                <Checkbox
                  label={t("platform.settings.tax.inclusive")}
                  checked={row.inclusive}
                  onChange={(e) => patch(i, { inclusive: e.target.checked })}
                />
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={t("platform.settings.tax.remove", { number: i + 1 })}
                  onClick={() => change(rows.filter((_, n) => n !== i))}
                >
                  ✕
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <div>
        <Button
          variant="outline"
          disabled={rows.length >= MAX_TAX_PRESETS}
          onClick={() =>
            change([...rows, { key: nextKey++, name: "", rate: "", inclusive: false }])
          }
        >
          {t("platform.settings.tax.add")}
        </Button>
      </div>
    </SettingCard>
  );
}
