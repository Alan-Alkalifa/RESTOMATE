import type { MetadataRoute } from "next";
import { LOCALES } from "@/components/i18n/locale";
import { PAGES, pathFor } from "./_marketing/_lib/paths";
import { languageAlternates, siteOrigin } from "./_marketing/_lib/seo";

/** Every public marketing page in both languages, each with its hreflang pairs. Empty when the site URL is not set. */
export default function sitemap(): MetadataRoute.Sitemap {
  const origin = siteOrigin();
  if (!origin) return [];
  return PAGES.flatMap((page) =>
    LOCALES.map((locale) => ({
      url: `${origin}${pathFor(page, locale)}`,
      alternates: {
        languages: Object.fromEntries(
          Object.entries(languageAlternates(page))
            .filter(([k]) => k !== "x-default")
            .map(([k, v]) => [k, `${origin}${v}`]),
        ),
      },
    })),
  );
}
