import type { ReactNode } from "react";
import type { MarketingPage } from "../_lib/paths";
import { getYear } from "./year";
import { MarketingFooter, MarketingHeader } from "./chrome";

/** One marketing page: header, content, footer. The language and `<html lang>` come from the root layout of its address. */
export async function MarketingFrame({
  page,
  children,
}: {
  page: MarketingPage;
  children: ReactNode;
}) {
  const year = await getYear();
  return (
    <div className="flex min-h-dvh flex-col bg-dominant-50">
      <MarketingHeader page={page} />
      <main className="flex-1">{children}</main>
      <MarketingFooter year={year} />
    </div>
  );
}
