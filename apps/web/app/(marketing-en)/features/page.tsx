import type { Metadata } from "next";
import { MarketingFrame } from "@/app/_marketing/_components/frame";
import { marketingMetadata } from "@/app/_marketing/_lib/seo";
import { FeaturesPage } from "@/app/_marketing/_pages/features";

export const metadata: Metadata = marketingMetadata("en", "features");

export default function Page() {
  return (
    <MarketingFrame page="features">
      <FeaturesPage locale="en" />
    </MarketingFrame>
  );
}
