import type { Metadata } from "next";
import { MarketingFrame } from "@/app/_marketing/_components/frame";
import { marketingMetadata } from "@/app/_marketing/_lib/seo";
import { HomePage } from "@/app/_marketing/_pages/home";
import { messages } from "@/messages";

// A layout's title template only reaches the pages below it. The English home page is in the layout's own
// segment, so it adds the suffix itself, like the Indonesian one gets from the template.
const home = marketingMetadata("en", "home");
export const metadata: Metadata = {
  ...home,
  title: `${home.title as string} · ${messages.en["auth.screen.brand"]}`,
};

export default function Page() {
  return (
    <MarketingFrame page="home">
      <HomePage locale="en" />
    </MarketingFrame>
  );
}
