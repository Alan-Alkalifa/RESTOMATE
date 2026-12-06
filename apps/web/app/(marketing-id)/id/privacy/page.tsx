import type { Metadata } from "next";
import { MarketingFrame } from "@/app/_marketing/_components/frame";
import { marketingMetadata } from "@/app/_marketing/_lib/seo";
import { LegalPage } from "@/app/_marketing/_pages/legal";

export const metadata: Metadata = marketingMetadata("id", "privacy");

export default function Page() {
  return (
    <MarketingFrame page="privacy">
      <LegalPage locale="id" doc="privacy" />
    </MarketingFrame>
  );
}
