import { Badge } from "@/components/ui/badge";
import type { Translate } from "@/components/i18n/translate";

/** Active or suspended, in words and colour (never colour alone). */
export function TenantStatusBadge({ status, t }: { status: "active" | "suspended"; t: Translate }) {
  return (
    <Badge tone={status === "active" ? "success" : "danger"}>
      {t(`platform.tenants.status.${status}`)}
    </Badge>
  );
}

const SUB_TONE = {
  trialing: "info",
  active: "success",
  past_due: "warning",
  canceled: "neutral",
} as const;

/** A subscription's state. An unknown value is shown as it is. */
export function SubscriptionBadge({ status, t }: { status: string; t: Translate }) {
  const tone = SUB_TONE[status as keyof typeof SUB_TONE] ?? "neutral";
  const key = `platform.tenants.sub.${status}`;
  const label = t(key);
  return <Badge tone={tone}>{label === key ? status : label}</Badge>;
}
