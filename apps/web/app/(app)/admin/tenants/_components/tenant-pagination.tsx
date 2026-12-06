import Link from "next/link";
import type { Translate } from "@/components/i18n/translate";
import { buttonClasses } from "@/components/ui/button-variants";
import type { TenantQuery } from "./tenant-filters";

function href(query: TenantQuery, page: number): string {
  const params = new URLSearchParams();
  if (query.search) params.set("search", query.search);
  if (query.packageKey) params.set("packageKey", query.packageKey);
  if (query.status) params.set("status", query.status);
  if (page > 1) params.set("page", String(page));
  const text = params.toString();
  return text ? `/admin/tenants?${text}` : "/admin/tenants";
}

/** Previous and next, as links, so the page is in the address and Back works. */
export function TenantPagination({
  query,
  page,
  pageSize,
  total,
  t,
}: {
  query: TenantQuery;
  page: number;
  pageSize: number;
  total: number;
  t: Translate;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  const link = buttonClasses({ variant: "outline", size: "sm" });
  const off = "pointer-events-none opacity-50";
  return (
    <nav
      aria-label={t("platform.tenants.pagination")}
      className="flex items-center justify-between gap-3"
    >
      <p className="text-body-sm text-text-secondary">
        {t("platform.tenants.page", { page, pages })}
      </p>
      <div className="flex gap-2">
        {page > 1 ? (
          <Link href={href(query, page - 1)} rel="prev" className={link}>
            {t("platform.tenants.prev")}
          </Link>
        ) : (
          <span aria-disabled="true" className={`${link} ${off}`}>
            {t("platform.tenants.prev")}
          </span>
        )}
        {page < pages ? (
          <Link href={href(query, page + 1)} rel="next" className={link}>
            {t("platform.tenants.next")}
          </Link>
        ) : (
          <span aria-disabled="true" className={`${link} ${off}`}>
            {t("platform.tenants.next")}
          </span>
        )}
      </div>
    </nav>
  );
}
