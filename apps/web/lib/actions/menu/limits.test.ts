import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { DIETARY_TAGS, MENU_NAME_MAX, MENU_PRICE_MAX, isDietaryTag } from "./limits";

describe("menu limits match the database", () => {
  const dir = join(import.meta.dirname, "../../../../../supabase/migrations");
  const file = readdirSync(dir).find((f) => f.endsWith("_menu_schema.sql"));
  const sql = readFileSync(join(dir, file ?? ""), "utf8");

  it("has the same dietary tags", () => {
    const stored = [
      ...(sql.match(/dietary_tags <@ array\[([^\]]*)\]/)?.[1] ?? "").matchAll(/'(\w+)'/g),
    ].map((m) => m[1]);
    expect(stored).toEqual([...DIETARY_TAGS]);
  });
  it("has the same name and price limits", () => {
    expect(sql).toContain(`between 1 and ${MENU_NAME_MAX}`);
    expect(sql).toContain(`between 0 and ${MENU_PRICE_MAX}`);
  });
  it("tells a tag from anything else", () => {
    expect(isDietaryTag("halal")).toBe(true);
    expect(isDietaryTag("kosher")).toBe(false);
    expect(isDietaryTag(1)).toBe(false);
  });
});
