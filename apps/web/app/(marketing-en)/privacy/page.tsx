import type { Metadata } from "next";
import { MarketingFrame } from "@/app/_marketing/_components/frame";
import { marketingMetadata } from "@/app/_marketing/_lib/seo";
import { LegalPage } from "@/app/_marketing/_pages/legal";

export const metadata: Metadata = marketingMetadata("en", "privacy");

export default function Page() {
  return (
    <MarketingFrame page="privacy">
      <LegalPage locale="en" doc="privacy" />
    </MarketingFrame>
  );
}
