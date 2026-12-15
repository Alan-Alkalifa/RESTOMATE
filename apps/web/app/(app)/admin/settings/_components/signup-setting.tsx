"use client";

import { useState } from "react";
import { useI18n } from "@/components/i18n/provider";
import { useResetOnChange } from "@/components/shell/use-reset-on-change";
import { Switch } from "@/components/ui/field";
import { setSignupEnabled } from "@/lib/actions/platform/settings/actions";
import { signupEnabledSchema } from "@/lib/actions/platform/settings/schemas";
import { SettingCard } from "./setting-card";
import { useSettingSave } from "./use-setting-save";

/** The signup switch. The result line says what visitors get right now, from the saved value. */
export function SignupSetting({ enabled }: { enabled: boolean }) {
  const { t } = useI18n();
  const [value, setValue] = useState(enabled);
  const s = useSettingSave(signupEnabledSchema, setSignupEnabled);
  useResetOnChange(String(enabled), () => setValue(enabled));
  return (
    <SettingCard
      id="setting-signup"
      title={t("platform.settings.signup.title")}
      onSubmit={() => s.save({ enabled: value })}
      pending={s.pending}
      saved={s.saved}
      formError={s.form ?? s.fields.enabled ?? null}
      note={t(
        enabled ? "platform.settings.signup.result.open" : "platform.settings.signup.result.closed",
      )}
    >
      <Switch
        label={t("platform.settings.signup.label")}
        helper={t("platform.settings.signup.helper")}
        checked={value}
        onChange={(e) => {
          setValue(e.target.checked);
          s.touched();
        }}
      />
    </SettingCard>
  );
}
