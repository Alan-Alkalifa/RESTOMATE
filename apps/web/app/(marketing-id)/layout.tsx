import type { ReactNode } from "react";
import { MarketingRoot, marketingRootMetadata } from "../_marketing/root";

export const generateMetadata = marketingRootMetadata;

export default function RootLayout({ children }: { children: ReactNode }) {
  return <MarketingRoot locale="id">{children}</MarketingRoot>;
}
