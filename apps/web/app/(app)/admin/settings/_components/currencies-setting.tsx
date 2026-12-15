"use client";

import { useState } from "react";
import { useI18n } from "@/components/i18n/provider";
import { useResetOnChange } from "@/components/shell/use-reset-on-change";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { setDefaultCurrencies } from "@/lib/actions/platform/settings/actions";
import { MAX_CURRENCIES, defaultCurrenciesSchema } from "@/lib/actions/platform/settings/schemas";
import { SettingCard } from "./setting-card";
import { useSettingSave } from "./use-setting-save";

/** An ordered list of currency codes: add, remove, move. The server keeps the order. */
export function CurrenciesSetting({ currencies }: { currencies: string[] }) {
  const { t } = useI18n();
  const [list, setList] = useState(currencies);
  const [draft, setDraft] = useState("");
  const s = useSettingSave(defaultCurrenciesSchema, setDefaultCurrencies);
  useResetOnChange(currencies.join(","), () => {
    setList(currencies);
    setDraft("");
  });
  const change = (next: string[]) => {
    setList(next);
    s.touched();
  };
  const add = () => {
    const code = draft.trim().toUpperCase();
    if (!code || list.includes(code)) return setDraft("");
    change([...list, code]);
    setDraft("");
  };
  const move = (index: number, by: -1 | 1) => {
    const next = [...list];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    change(next);
  };
  // The server names a bad entry by its path ("currencies.1"); a list-wide rule by "currencies".
  const message = Object.entries(s.fields).find(([f]) => f.startsWith("currencies"))?.[1];
  const badAt = (i: number) => Boolean(s.fields[`currencies.${i}`]);

  return (
    <SettingCard
      id="setting-currencies"
      title={t("platform.settings.currencies.title")}
      onSubmit={() => s.save({ currencies: list })}
      pending={s.pending}
      saved={s.saved}
      formError={s.form}
      note={t("platform.settings.not_used")}
    >
      <p className="text-body-sm text-text-secondary">{t("platform.settings.currencies.helper")}</p>
      {list.length === 0 ? (
        <p className="text-body text-text-secondary">{t("platform.settings.currencies.empty")}</p>
      ) : (
        <ol
          aria-label={t("platform.settings.currencies.list")}
          className="flex flex-col divide-y divide-border rounded-md border border-border"
        >
          {list.map((code, i) => (
            <li key={code} className="flex flex-wrap items-center justify-between gap-2 px-3 py-1">
              <span className={`font-mono text-body ${badAt(i) ? "text-danger-700" : "text-text"}`}>
                {i + 1}. {code}
              </span>
              <span className="flex gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={i === 0}
                  aria-label={t("platform.settings.currencies.up", { code })}
                  onClick={() => move(i, -1)}
                >
                  ↑
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={i === list.length - 1}
                  aria-label={t("platform.settings.currencies.down", { code })}
                  onClick={() => move(i, 1)}
                >
                  ↓
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={t("platform.settings.currencies.remove", { code })}
                  onClick={() => change(list.filter((_, n) => n !== i))}
                >
                  ✕
                </Button>
              </span>
            </li>
          ))}
        </ol>
      )}
      {message ? (
        <p role="alert" className="text-body-sm text-danger-700">
          {t(message)}
        </p>
      ) : null}
      <div className="flex items-end gap-2">
        <Field label={t("platform.settings.currencies.label")} className="max-w-40 flex-1">
          <Input
            value={draft}
            maxLength={3}
            autoComplete="off"
            onChange={(e) => setDraft(e.target.value.toUpperCase())}
            onKeyDown={(e) => {
              // Enter adds the code; it must not save the whole setting.
              if (e.key === "Enter") {
                e.preventDefault();
                add();
              }
            }}
          />
        </Field>
        <Button variant="outline" disabled={list.length >= MAX_CURRENCIES} onClick={add}>
          {t("platform.settings.currencies.add")}
        </Button>
      </div>
    </SettingCard>
  );
}
