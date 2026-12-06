import type { Metadata } from "next";
import { MarketingFrame } from "@/app/_marketing/_components/frame";
import { marketingMetadata } from "@/app/_marketing/_lib/seo";
import { PricingPage } from "@/app/_marketing/_pages/pricing";

export const metadata: Metadata = marketingMetadata("en", "pricing");

export default function Page() {
  return (
    <MarketingFrame page="pricing">
      <PricingPage locale="en" />
    </MarketingFrame>
  );
}
