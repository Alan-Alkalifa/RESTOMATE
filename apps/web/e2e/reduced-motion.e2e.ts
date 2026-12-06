import { expect, test, type Page } from "@playwright/test";

// DESIGN 4.5: with prefers-reduced-motion, movement goes and only opacity fades stay; the marketing page
// has no smooth scroll and no moving reveals. The `/dev` gallery (development and preview builds) has a
// modal, a sheet and a toast, so all three are checked.

type Sample = { key: string; transform: string; opacity: string };

/** Samples every frame for `ms` after `trigger`, for elements matching `selector` and their parents. */
async function sample(
  page: Page,
  selector: string,
  ms: number,
  trigger: () => Promise<void>,
): Promise<Sample[]> {
  const sampler = page.evaluate(
    ([sel, duration]) =>
      new Promise<Sample[]>((resolve) => {
        const out: Sample[] = [];
        const start = performance.now();
        const tick = () => {
          document.querySelectorAll(sel).forEach((el, index) => {
            let node: Element | null = el;
            for (let depth = 0; node && depth < 3; depth += 1, node = node.parentElement) {
              const style = getComputedStyle(node);
              out.push({
                key: `${index}:${depth}`,
                transform: style.transform,
                opacity: style.opacity,
              });
            }
          });
          if (performance.now() - start < duration) requestAnimationFrame(tick);
          else resolve(out);
        };
        requestAnimationFrame(tick);
      }),
    [selector, ms] as const,
  );
  await trigger();
  return sampler;
}

/**
 * Samples until the element has settled instead of for a fixed time, so a slow runner cannot cut the
 * window short. Every inline style write Motion makes is recorded as it happens (MutationObserver), on top
 * of a per-frame read, so the values seen do not depend on how many frames this sampler itself got.
 * "Settled" is 15 frames in a row with the same transform and opacity after the element appeared; the
 * `maxMs` limit only ends a run that never settles.
 */
async function sampleUntilSettled(
  page: Page,
  selector: string,
  maxMs: number,
  trigger: () => Promise<void>,
): Promise<Sample[]> {
  const sampler = page.evaluate(
    ([sel, limit]) =>
      new Promise<Sample[]>((resolve) => {
        const out: Sample[] = [];
        const ids = new Map<Element, number>();
        const idOf = (el: Element) => {
          if (!ids.has(el)) ids.set(el, ids.size);
          return ids.get(el)!;
        };
        const record = (el: Element, key: string) => {
          const style = getComputedStyle(el);
          out.push({ key, transform: style.transform, opacity: style.opacity });
        };
        const observer = new MutationObserver((records) => {
          for (const r of records) {
            const el = r.target as Element;
            if (el.matches(sel) || el.closest(sel) || el.querySelector(sel))
              record(el, `w${idOf(el)}`);
          }
        });
        observer.observe(document.documentElement, {
          attributes: true,
          attributeFilter: ["style"],
          subtree: true,
        });
        const start = performance.now();
        let last = "";
        let still = 0;
        const finish = () => {
          observer.disconnect();
          resolve(out);
        };
        const tick = () => {
          const el = document.querySelector(sel);
          if (el) {
            let node: Element | null = el;
            let state = "";
            for (let depth = 0; node && depth < 3; depth += 1, node = node.parentElement) {
              const style = getComputedStyle(node);
              state += `${style.transform}|${style.opacity};`;
              out.push({ key: `f${depth}`, transform: style.transform, opacity: style.opacity });
            }
            still = state === last ? still + 1 : 0;
            last = state;
          }
          if (still >= 15 || performance.now() - start > limit) finish();
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
    [selector, maxMs] as const,
  );
  await trigger();
  return sampler;
}

/** For a failure message: which elements changed transform, and a few of the values. */
function movingDetail(samples: Sample[]): string {
  const seen = new Map<string, Set<string>>();
  for (const s of samples) seen.set(s.key, (seen.get(s.key) ?? new Set<string>()).add(s.transform));
  return JSON.stringify(
    [...seen].filter(([, v]) => v.size >= 3).map(([k, v]) => [k, [...v].slice(0, 4)]),
  );
}

/**
 * Movement is a transform that takes three or more values across frames: an eased animation passes through
 * many. A fixed transform (centering) has one, and with reduced motion Motion snaps an element from its
 * hidden offset to its final place in one step while it is still transparent: two values, no movement.
 */
function moves(samples: Sample[]): boolean {
  const seen = new Map<string, Set<string>>();
  for (const s of samples) {
    const values = seen.get(s.key) ?? new Set<string>();
    values.add(s.transform);
    seen.set(s.key, values);
  }
  return [...seen.values()].some((values) => values.size >= 3);
}

const SURFACES = [
  { name: "modal", button: "Open modal", selector: 'dialog, [role="dialog"]' },
  { name: "sheet", button: "Open sheet", selector: 'dialog, [role="dialog"]' },
  { name: "toast", button: "Success toast", selector: '[role="status"], [role="alert"]' },
] as const;

test.describe("reduced motion on", () => {
  test.use({ reducedMotion: "reduce" });

  for (const surface of SURFACES) {
    test(`${surface.name}: nothing moves, it only fades`, async ({ page }) => {
      await page.goto("/dev");
      const button = page.getByRole("button", { name: surface.button });
      await expect(button).toBeVisible({ timeout: 60_000 });
      const samples = await sample(page, surface.selector, 700, () => button.click());
      expect(samples.length, `no ${surface.name} frames were sampled`).toBeGreaterThan(0);
      expect(
        moves(samples),
        `${surface.name} moved with reduced motion: ${movingDetail(samples)}`,
      ).toBe(false);
    });
  }

  test("marketing page: no smooth scroll and no moving reveals", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await lenisTakesOverWheel(page), "Lenis is smoothing the wheel scroll").toBe(false);
    const state = await page.evaluate(() => ({
      inlineTransforms: document.querySelectorAll('main [style*="transform"]').length,
      hidden: [...document.querySelectorAll("main h1, main h2, main p")].filter(
        (el) => getComputedStyle(el).opacity === "0",
      ).length,
    }));
    expect(state.inlineTransforms, "elements a script left transformed").toBe(0);
    expect(state.hidden, "text still invisible after scrolling").toBe(0);
  });
});

/**
 * Whether Lenis takes over wheel scrolling. Lenis cancels a wheel event (preventDefault) when it is smoothing
 * the scroll, and leaves it alone when it honours reduced motion, so the answer does not depend on frame timing.
 */
async function lenisTakesOverWheel(page: Page): Promise<boolean> {
  await page.waitForTimeout(1000);
  return page.evaluate(() => {
    const event = new WheelEvent("wheel", { deltaY: 200, bubbles: true, cancelable: true });
    document.body.dispatchEvent(event);
    return event.defaultPrevented;
  });
}

// Controls: without the preference the same checks must see movement, or the tests above prove nothing.
test.describe("reduced motion off (control)", () => {
  test.use({ reducedMotion: "no-preference" });

  test("the modal moves when motion is allowed", async ({ page }, testInfo) => {
    await page.goto("/dev");
    const button = page.getByRole("button", { name: "Open modal" });
    await expect(button).toBeVisible({ timeout: 60_000 });
    // Two things can make one run see nothing, and they are told apart on purpose:
    //  - the click did nothing: the button is on screen from the server render before React has attached
    //    its handler (a late hydration, worst on the slower tablet runs), so the dialog never opens. The
    //    click is simply repeated.
    //  - the dialog opened but the sampler saw no movement: the animation lasts about 200 ms and a starved
    //    runner can hide it. Opening the modal again is the same check on a fresh animation.
    // The test passes as soon as one opening shows movement. It fails if the dialog never opens or if no
    // opening shows movement, with a message that says which.
    // Only the open dialog is watched: the page also holds the sheet's closed <dialog>, which never
    // animates and would make the sampler think everything had settled before the modal started.
    const open = "dialog[open]";
    const dialog = page.locator(open);
    let saw = false;
    let attempts = 0;
    let opened = 0;
    let last: Sample[] = [];
    for (let attempt = 1; attempt <= 8 && !saw; attempt += 1) {
      attempts = attempt;
      last = await sampleUntilSettled(page, open, 3_000, () => button.click());
      if (last.length === 0) continue; // the click did nothing; try again
      opened += 1;
      saw = moves(last);
      if (!saw) {
        await page.keyboard.press("Escape");
        await expect(dialog).toBeHidden({ timeout: 10_000 });
      }
    }
    // Always recorded, so a run that needed more than one try is visible even though it passes.
    testInfo.annotations.push({
      type: "motion-control",
      description: `${saw ? "movement seen" : "NO movement"} after ${attempts} try(ies), dialog opened ${opened} time(s)`,
    });
    if (attempts > 1)
      console.warn(
        `reduced-motion control needed ${attempts} tries, the dialog opened ${opened} time(s) (slow runner or late hydration?)`,
      );
    expect(
      opened,
      `the dialog never opened in ${attempts} clicks (button clicked before hydration?)`,
    ).toBeGreaterThan(0);
    expect(
      saw,
      `the control saw no movement in ${opened} openings, so the check cannot tell: ${movingDetail(last)}`,
    ).toBe(true);
  });

  test("the marketing page smooth-scrolls when motion is allowed", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(
      await lenisTakesOverWheel(page),
      "the control saw no Lenis takeover, so the check cannot tell",
    ).toBe(true);
  });
});
