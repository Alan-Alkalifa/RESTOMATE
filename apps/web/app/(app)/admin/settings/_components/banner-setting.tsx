"use client";

import { useState } from "react";
import { useI18n } from "@/components/i18n/provider";
import { useResetOnChange } from "@/components/shell/use-reset-on-change";
import { createTranslate } from "@/components/i18n/translate";
import { BannerView } from "@/components/shell/banner-view";
import { Field, Select, Switch, Textarea } from "@/components/ui/field";
import { setMaintenanceBanner } from "@/lib/actions/platform/settings/actions";
import {
  BANNER_LEVELS,
  BANNER_MESSAGE_MAX,
  maintenanceBannerSchema,
  type MaintenanceBanner,
} from "@/lib/actions/platform/settings/schemas";
import { messages } from "@/messages";
import { SettingCard } from "./setting-card";
import { useSettingSave } from "./use-setting-save";

/**
 * The maintenance banner. Below the fields, a preview in each language uses the real banner
 * component, so the admin sees what visitors will see. It reflects what is typed; "Saved" and the
 * "shown / off" line reflect what is stored.
 */
export function BannerSetting({ banner }: { banner: MaintenanceBanner }) {
  const { t } = useI18n();
  const [enabled, setEnabled] = useState(banner.enabled);
  const [level, setLevel] = useState(banner.level);
  const [en, setEn] = useState(banner.message.en);
  const [id, setId] = useState(banner.message.id);
  const s = useSettingSave(maintenanceBannerSchema, setMaintenanceBanner);
  useResetOnChange(JSON.stringify(banner), () => {
    setEnabled(banner.enabled);
    setLevel(banner.level);
    setEn(banner.message.en);
    setId(banner.message.id);
  });
  const edit =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      s.touched();
    };
  const err = (field: string) => (s.fields[field] ? t(s.fields[field]) : undefined);
  const count = (text: string) => t("platform.settings.banner.count", { count: [...text].length });

  return (
    <SettingCard
      id="setting-banner"
      title={t("platform.settings.banner.title")}
      onSubmit={() => s.save({ enabled, level, message: { en, id } })}
      pending={s.pending}
      saved={s.saved}
      formError={s.form ?? s.fields.enabled ?? s.fields.message ?? null}
    >
      <Switch
        label={t("platform.settings.banner.enabled")}
        helper={t("platform.settings.banner.helper")}
        checked={enabled}
        onChange={(e) => edit(setEnabled)(e.target.checked)}
      />
      <Field
        label={t("platform.settings.banner.level")}
        error={err("level")}
        className="sm:max-w-xs"
      >
        <Select value={level} onChange={(e) => edit(setLevel)(e.target.value as typeof level)}>
          {BANNER_LEVELS.map((l) => (
            <option key={l} value={l}>
              {t(`platform.settings.banner.level.${l}`)}
            </option>
          ))}
        </Select>
      </Field>
      <div className="grid gap-4 lg:grid-cols-2">
        <Field
          label={t("platform.settings.banner.message_en")}
          helper={count(en)}
          error={err("message.en")}
        >
          <Textarea
            name="messageEn"
            rows={3}
            lang="en"
            value={en}
            maxLength={BANNER_MESSAGE_MAX * 2}
            onChange={(e) => edit(setEn)(e.target.value)}
          />
        </Field>
        <Field
          label={t("platform.settings.banner.message_id")}
          helper={count(id)}
          error={err("message.id")}
        >
          <Textarea
            name="messageId"
            rows={3}
            lang="id"
            value={id}
            maxLength={BANNER_MESSAGE_MAX * 2}
            onChange={(e) => edit(setId)(e.target.value)}
          />
        </Field>
      </div>
      <div className="flex flex-col gap-2">
        <h3 className="text-body-sm font-medium text-text">
          {t("platform.settings.banner.preview")}
        </h3>
        <p className="text-body-sm text-text-secondary">
          {t(
            banner.enabled
              ? "platform.settings.banner.preview_on"
              : "platform.settings.banner.preview_off",
          )}
        </p>
        {(["en", "id"] as const).map((locale) => {
          const text = (locale === "en" ? en : id).trim();
          return (
            <div key={locale} className="overflow-hidden rounded-md border border-border">
              <p className="bg-surface-muted px-3 py-1 text-caption font-bold uppercase tracking-caption text-text-secondary">
                {t(`platform.settings.banner.lang.${locale}`)}
              </p>
              {text ? (
                <BannerView
                  level={level}
                  message={text}
                  t={createTranslate(locale, messages[locale])}
                  className="border-b-0"
                />
              ) : (
                <p className="px-3 py-2.5 text-body-sm text-text-muted">
                  {t("platform.settings.banner.preview_empty")}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </SettingCard>
  );
}
