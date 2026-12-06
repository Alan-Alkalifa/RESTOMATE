import type { Metadata } from "next";
import { MarketingFrame } from "@/app/_marketing/_components/frame";
import { marketingMetadata } from "@/app/_marketing/_lib/seo";
import { HomePage } from "@/app/_marketing/_pages/home";

export const metadata: Metadata = marketingMetadata("id", "home");

export default function Page() {
  return (
    <MarketingFrame page="home">
      <HomePage locale="id" />
    </MarketingFrame>
  );
}
