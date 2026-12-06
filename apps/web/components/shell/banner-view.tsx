import type { Translate } from "@/components/i18n/translate";
import { cn } from "@/components/ui/cn";
import type { PublicSettings } from "@/lib/actions/platform/settings/schemas";

type Banner = NonNullable<PublicSettings["maintenanceBanner"]>;

const TONE: Record<Banner["level"], string> = {
  info: "bg-primary-soft text-secondary-700",
  warning: "bg-warning-50 text-warning-700",
  critical: "bg-danger-50 text-danger-700",
};

/**
 * The banner itself. The message is plain text (React escapes it; it is never HTML). The level is
 * said in words as well as colour. A critical banner is announced at once, the others politely.
 * Also used by the settings preview, so the admin sees exactly what visitors see.
 */
export function BannerView({
  level,
  message,
  t,
  className,
}: {
  level: Banner["level"];
  message: string;
  t: Translate;
  className?: string;
}) {
  return (
    <div
      role={level === "critical" ? "alert" : "status"}
      className={cn(
        "flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-border px-page py-2.5 text-body-sm md:px-page-md",
        TONE[level],
        className,
      )}
    >
      <strong className="text-caption font-bold uppercase tracking-caption">
        {t(`maintenance.level.${level}`)}
      </strong>
      <span className="min-w-0 flex-1 whitespace-pre-line break-words">{message}</span>
    </div>
  );
}
