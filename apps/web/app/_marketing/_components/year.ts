import { cacheLife } from "next/cache";

/** The current year for the footer. Cached, so a prerender may read the clock (Cache Components); it refreshes daily. */
export async function getYear(): Promise<number> {
  "use cache";
  cacheLife("days");
  return new Date().getFullYear();
}
