"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useI18n } from "@/components/i18n/provider";
import { LOCATION_PARAM } from "@/components/shell/location-param";
import { cn } from "@/components/ui/cn";

/** Areas, Floor plan, Stations and QR codes, side by side. The chosen location stays in the link. */
export function VenueNav({ slug, showQr = false }: { slug: string; showQr?: boolean }) {
  const { t } = useI18n();
  const pathname = usePathname();
  const location = useSearchParams().get(LOCATION_PARAM);
  const base = `/app/${encodeURIComponent(slug)}/venue`;
  const suffix = location ? `?${LOCATION_PARAM}=${encodeURIComponent(location)}` : "";
  const items = [
    { href: base, label: t("venue.nav.areas") },
    { href: `${base}/floor`, label: t("venue.nav.floor") },
    { href: `${base}/stations`, label: t("venue.nav.stations") },
    // Only for `tables.manage`: the codes are secret links.
    ...(showQr ? [{ href: `${base}/qr`, label: t("venue.nav.qr") }] : []),
  ];
  return (
    <nav aria-label={t("venue.nav.label")} className="flex flex-wrap gap-2">
      {items.map((item) => {
        const active = pathname === item.href;
        return (
          <Link
            key={item.href}
            href={`${item.href}${suffix}`}
            aria-current={active ? "page" : undefined}
            className={cn(
              "inline-flex min-h-11 items-center rounded-md px-4 text-body font-medium transition-colors duration-fast ease-enter",
              active
                ? "bg-primary text-on-primary"
                : "border border-border-control bg-surface text-text hover:bg-dominant-50",
            )}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
