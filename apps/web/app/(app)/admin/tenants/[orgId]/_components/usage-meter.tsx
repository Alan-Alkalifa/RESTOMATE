import type { Translate } from "@/components/i18n/translate";
import { Badge } from "@/components/ui/badge";
import type { Usage } from "@/lib/actions/platform/tenants/schemas";

/**
 * One usage line: used against the limit, as text and as a bar. It copes with the three odd cases of
 * the contract: no limit (`null`), a limit of 0 (no plan, or a plan with none), and use above the
 * limit (a plan changed after the data grew). Over the limit is a warning in words, not an error.
 */
export function UsageMeter({ label, usage, t }: { label: string; usage: Usage; t: Translate }) {
  const { used, limit } = usage;
  const unlimited = limit === null;
  const over = !unlimited && used > limit;
  const percent = unlimited
    ? 0
    : limit === 0
      ? used > 0
        ? 100
        : 0
      : Math.min(100, (used / limit) * 100);
  const text = unlimited
    ? t("platform.tenant.usage.unlimited", { used })
    : t("platform.tenant.usage.of", { used, limit });
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-body-sm font-medium text-text">{label}</span>
        <span className="flex items-center gap-2 text-body-sm text-text-secondary">
          {over ? <Badge tone="warning">{t("platform.tenant.usage.over")}</Badge> : null}
          <span className="tabular-nums">{text}</span>
        </span>
      </div>
      {unlimited ? null : (
        <div
          role="meter"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={Math.max(limit, used, 1)}
          aria-valuenow={used}
          aria-valuetext={text}
          className="h-2 overflow-hidden rounded-full bg-dominant-200"
        >
          <div
            className={over ? "h-full bg-warning-700" : "h-full bg-secondary-600"}
            style={{ width: `${percent}%` }}
          />
        </div>
      )}
    </div>
  );
}
