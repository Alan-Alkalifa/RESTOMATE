"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import { useI18n } from "@/components/i18n/provider";
import { useResetOnChange } from "@/components/shell/use-reset-on-change";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox, Field, Input, Switch, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { createPackage, updatePackage } from "@/lib/actions/platform/packages/actions";
import {
  createPackageSchema,
  updatePackageSchema,
  type AdminPackage,
} from "@/lib/actions/platform/packages/schemas";
import { FEATURE_KEYS, type FeatureKey } from "@/lib/auth/keys";

type Limit = { unlimited: boolean; value: string };
type State = {
  key: string;
  name: string;
  description: string;
  currency: string;
  priceMonthly: string;
  priceYearly: string;
  trialDays: string;
  maxLocations: Limit;
  maxStaff: Limit;
  maxTables: Limit;
  features: Record<FeatureKey, boolean>;
  isPublic: boolean;
  sortOrder: string;
};
type Errors = Record<string, string>;

const limitOf = (n: number | null): Limit => ({
  unlimited: n === null,
  value: n === null ? "" : String(n),
});

function initialState(p?: AdminPackage): State {
  return {
    key: p?.key ?? "",
    name: p?.name ?? "",
    description: p?.description ?? "",
    currency: p?.currency ?? "IDR",
    priceMonthly: String(p?.priceMonthly ?? 0),
    priceYearly: String(p?.priceYearly ?? 0),
    trialDays: String(p?.trialDays ?? 14),
    maxLocations: limitOf(p ? p.maxLocations : 1),
    maxStaff: limitOf(p ? p.maxStaff : 5),
    maxTables: limitOf(p ? p.maxTables : 10),
    features:
      p?.features ??
      (Object.fromEntries(FEATURE_KEYS.map((k) => [k, false])) as Record<FeatureKey, boolean>),
    isPublic: p?.isPublic ?? false,
    sortOrder: String(p?.sortOrder ?? 0),
  };
}

/** A blank or non-numeric entry becomes NaN, which the schema refuses with the field's own key. */
const num = (text: string) => (text.trim() === "" ? Number.NaN : Number(text));
const limitValue = (l: Limit) => (l.unlimited ? null : num(l.value));

/**
 * The package editor (create and edit). One shared Zod schema checks it in the browser; the server
 * checks it again. Numbers are typed as text so a half-typed value is not lost. Limits are `null`
 * for "no limit". When restaurants are on the plan, saving asks first and says how many are affected.
 */
export function PackageForm({
  pkg,
  affected,
}: {
  /** Omit to create. */
  pkg?: AdminPackage;
  /** Restaurants on this plan now, or null when the count failed. */
  affected: number | null;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const editing = Boolean(pkg);
  const [s, setS] = useState<State>(() => initialState(pkg));
  const [errors, setErrors] = useState<Errors>({});
  const [confirm, setConfirm] = useState(false);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();
  useResetOnChange(JSON.stringify(pkg ?? null), () => {
    setS(initialState(pkg));
    setErrors({});
    setConfirm(false);
  });
  const set = <K extends keyof State>(k: K, v: State[K]) => {
    setS((prev) => ({ ...prev, [k]: v }));
    setSaved(false);
  };

  function payload() {
    const fields = {
      name: s.name,
      description: s.description,
      currency: s.currency,
      priceMonthly: num(s.priceMonthly),
      priceYearly: num(s.priceYearly),
      trialDays: num(s.trialDays),
      maxLocations: limitValue(s.maxLocations),
      maxStaff: limitValue(s.maxStaff),
      maxTables: limitValue(s.maxTables),
      features: s.features,
      isPublic: s.isPublic,
      sortOrder: num(s.sortOrder),
    };
    return pkg ? { packageId: pkg.id, ...fields } : { key: s.key, ...fields };
  }

  /** The first message key of each field. Returns null when the input is valid. */
  function check(): Errors | null {
    const parsed = (pkg ? updatePackageSchema : createPackageSchema).safeParse(payload());
    if (parsed.success) return null;
    const out: Errors = {};
    for (const issue of parsed.error.issues) {
      const field = String(issue.path[0] ?? "form");
      out[field] ??= issue.message;
    }
    return out;
  }

  function send() {
    if (pending) return;
    start(async () => {
      try {
        const body = payload();
        const result = pkg ? await updatePackage(body) : await createPackage(body);
        if (result.ok) {
          setConfirm(false);
          if (pkg) {
            setSaved(true);
            // The server refreshed the public cache tag; nothing is cached here.
            router.refresh();
          } else router.push("/admin/packages");
          return;
        }
        setConfirm(false);
        const next: Errors = {};
        for (const [field, keys] of Object.entries(result.error.fieldErrors ?? {})) {
          if (keys[0]) next[field] = keys[0];
        }
        if (Object.keys(next).length === 0) next.form = `error.${result.error.code}`;
        setErrors(next);
      } catch {
        setConfirm(false);
        setErrors({ form: "error.unavailable" });
      }
    });
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    const found = check();
    setErrors(found ?? {});
    if (found) return;
    if (pkg && (affected === null || affected > 0)) setConfirm(true);
    else send();
  }

  const err = (field: string) => (errors[field] ? t(errors[field]) : undefined);

  // The checkbox stays outside the Field: inside it, it would share the input's id.
  const limitField = (field: "maxLocations" | "maxStaff" | "maxTables", label: string) => (
    <div className="flex flex-col">
      <Field label={label} error={err(field)}>
        <Input
          name={field}
          inputMode="numeric"
          value={s[field].value}
          disabled={s[field].unlimited}
          onChange={(e) => set(field, { unlimited: false, value: e.target.value })}
        />
      </Field>
      <Checkbox
        label={t("platform.package.field.unlimited")}
        checked={s[field].unlimited}
        onChange={(e) => set(field, { unlimited: e.target.checked, value: "" })}
      />
    </div>
  );

  const affectedText =
    affected === null
      ? t("platform.package.affected.unknown")
      : affected === 0
        ? t("platform.package.affected.none")
        : t("platform.package.affected.some", { count: affected });

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-6">
      {errors.form ? (
        <p role="alert" className="rounded-md bg-danger-50 p-3 text-body-sm text-danger-700">
          {t(errors.form)}
        </p>
      ) : null}
      {/* Always there, so a screen reader hears the line appear; out of the layout while empty. */}
      <div role="status" className={saved ? undefined : "sr-only"}>
        {saved ? (
          <p className="rounded-md bg-success-50 p-3 text-body-sm text-success-700">
            {t("platform.package.saved")}
          </p>
        ) : null}
      </div>
      {editing ? (
        <p role="note" className="rounded-md bg-warning-50 p-3 text-body-sm text-warning-700">
          {affectedText}
        </p>
      ) : null}

      <Card as="section" aria-labelledby="pkg-basics" className="flex flex-col gap-4">
        <h2 id="pkg-basics" className="text-h3 text-text">
          {t("platform.package.section.basics")}
        </h2>
        <Field
          label={t("platform.package.field.key")}
          helper={t("platform.package.field.key_helper")}
          error={err("key")}
          required={!editing}
        >
          <Input
            name="key"
            value={s.key}
            readOnly={editing}
            autoComplete="off"
            maxLength={32}
            onChange={(e) => set("key", e.target.value)}
          />
        </Field>
        <Field label={t("platform.package.field.name")} error={err("name")} required>
          <Input
            name="name"
            value={s.name}
            maxLength={80}
            onChange={(e) => set("name", e.target.value)}
          />
        </Field>
        <Field label={t("platform.package.field.description")} error={err("description")}>
          <Textarea
            name="description"
            rows={3}
            value={s.description}
            onChange={(e) => set("description", e.target.value)}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Switch
            label={t("platform.package.field.is_public")}
            checked={s.isPublic}
            onChange={(e) => set("isPublic", e.target.checked)}
          />
          <Field
            label={t("platform.package.field.sort_order")}
            helper={t("platform.package.field.sort_helper")}
            error={err("sortOrder")}
          >
            <Input
              name="sortOrder"
              inputMode="numeric"
              value={s.sortOrder}
              onChange={(e) => set("sortOrder", e.target.value)}
            />
          </Field>
        </div>
      </Card>

      <Card as="section" aria-labelledby="pkg-price" className="flex flex-col gap-4">
        <h2 id="pkg-price" className="text-h3 text-text">
          {t("platform.package.section.price")}
        </h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label={t("platform.package.field.currency")} error={err("currency")} required>
            <Input
              name="currency"
              value={s.currency}
              maxLength={3}
              autoComplete="off"
              onChange={(e) => set("currency", e.target.value.toUpperCase())}
            />
          </Field>
          <Field
            label={t("platform.package.field.price_monthly")}
            helper={t("platform.package.field.price_helper")}
            error={err("priceMonthly")}
            required
          >
            <Input
              name="priceMonthly"
              inputMode="numeric"
              value={s.priceMonthly}
              onChange={(e) => set("priceMonthly", e.target.value)}
            />
          </Field>
          <Field
            label={t("platform.package.field.price_yearly")}
            error={err("priceYearly")}
            required
          >
            <Input
              name="priceYearly"
              inputMode="numeric"
              value={s.priceYearly}
              onChange={(e) => set("priceYearly", e.target.value)}
            />
          </Field>
        </div>
        <Field
          label={t("platform.package.field.trial_days")}
          helper={t("platform.package.field.trial_helper")}
          error={err("trialDays")}
          required
          className="sm:max-w-xs"
        >
          <Input
            name="trialDays"
            inputMode="numeric"
            value={s.trialDays}
            onChange={(e) => set("trialDays", e.target.value)}
          />
        </Field>
      </Card>

      <Card as="section" aria-labelledby="pkg-limits" className="flex flex-col gap-4">
        <h2 id="pkg-limits" className="text-h3 text-text">
          {t("platform.package.section.limits")}
        </h2>
        <p className="text-body-sm text-text-secondary">
          {t("platform.package.field.limit_helper")}
        </p>
        <div className="grid gap-4 sm:grid-cols-3">
          {limitField("maxLocations", t("platform.package.field.max_locations"))}
          {limitField("maxStaff", t("platform.package.field.max_staff"))}
          {limitField("maxTables", t("platform.package.field.max_tables"))}
        </div>
      </Card>

      <Card as="section" aria-labelledby="pkg-features" className="flex flex-col gap-2">
        <h2 id="pkg-features" className="text-h3 text-text">
          {t("platform.package.section.features")}
        </h2>
        {errors.features ? (
          <p role="alert" className="text-body-sm text-danger-700">
            {t(errors.features)}
          </p>
        ) : null}
        <div className="grid gap-x-6 sm:grid-cols-2">
          {FEATURE_KEYS.map((key) => (
            <Checkbox
              key={key}
              label={t(`platform.feature.${key}`)}
              checked={s.features[key]}
              onChange={(e) => set("features", { ...s.features, [key]: e.target.checked })}
            />
          ))}
        </div>
      </Card>

      <div className="flex justify-end gap-3">
        <Button type="submit" loading={pending && !confirm}>
          {t(editing ? "platform.package.save" : "platform.package.create")}
        </Button>
      </div>

      {pkg && affected !== 0 ? (
        <Modal
          open={confirm}
          onClose={() => (pending ? undefined : setConfirm(false))}
          closeLabel={t("common.close")}
          dismissOnBackdrop={false}
          title={t("platform.package.confirm.title", { name: pkg.name })}
          description={
            affected === null
              ? t("platform.package.affected.unknown")
              : t("platform.package.confirm.description", { count: affected })
          }
          footer={
            <>
              <Button variant="ghost" onClick={() => setConfirm(false)} disabled={pending}>
                {t("common.cancel")}
              </Button>
              <Button onClick={send} loading={pending}>
                {t("platform.package.confirm.save")}
              </Button>
            </>
          }
        >
          <p className="text-body-sm text-text-secondary">
            {t("platform.package.field.limit_helper")}
          </p>
        </Modal>
      ) : null}
    </form>
  );
}
