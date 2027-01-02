import { expect, firefox, type Page, test } from "@playwright/test";
import { APP } from "../playwright.config.ts";
import { expectAccessible } from "./accessible.ts";

// What is read on the page, in its order: the first words, then a sentence
// at each step.
const TOLD = [
  "Share website prototypes",
  "Publish the folder",
  "The site has an address",
  "It opens to the people",
];

// How much of each can be read at each of a number of steps of the whole
// scroll, 1 when it is there in full and 0 when it is off the screen, and how
// much of a screen a step is. One question for all, which takes seconds.
function readAlong(page: Page, steps: number) {
  return page.locator("html").evaluate(
    async (html, { steps, texts }) => {
      const view = html.ownerDocument.defaultView;
      const told = texts.map((text) =>
        [...html.querySelectorAll("h1, p")].find((one) =>
          one.textContent.startsWith(text),
        ),
      );
      const signIn = html.querySelector('a[href="/sign-in"]');
      const shown = (one: typeof signIn) => {
        if (!one) return 0;
        const { top, bottom } = one.getBoundingClientRect();
        if (top < 0 || bottom > view.innerHeight) return 0;
        // The first words fade with what holds them.
        const around = one.closest(".words") ?? one;
        return Number(view.getComputedStyle(around).opacity);
      };
      const step = (html.scrollHeight - view.innerHeight) / steps;
      const seen = [];
      for (let at = 0; at <= steps; at += 1) {
        view.scrollTo(0, step * at);
        for (let frame = 0; frame < 2; frame += 1) {
          await new Promise((done) => view.requestAnimationFrame(done));
        }
        seen.push({ told: told.map(shown), signIn: shown(signIn) });
      }
      return { seen, step: step / view.innerHeight };
    },
    { steps, texts: TOLD },
  );
}

// Everything the page says is there at once, and its foot comes right after.
async function expectStill(page: Page) {
  for (const text of TOLD) {
    await expect(page.getByText(text)).toBeVisible();
    await expect(page.getByText(text)).toHaveCSS("opacity", "1");
  }
  const moving = await page
    .locator("html")
    .evaluate((html) => html.ownerDocument.getAnimations().length);
  expect(moving).toBe(0);
  const last = await page.getByText(TOLD.at(-1) ?? "").boundingBox();
  const stage = await page.locator(".stage").boundingBox();
  if (last === null || stage === null) throw new Error("nothing is shown");
  const under = stage.y + stage.height - (last.y + last.height);
  expect(under).toBeGreaterThanOrEqual(0);
  expect(under).toBeLessThan(64);
}

// The sizes of a laptop, of a small phone and of a phone on its side.
for (const [width, height] of [
  [1280, 800],
  [320, 568],
  [844, 390],
] as const) {
  test(`the scroll of the home page gives time to read each sentence, one after the other, on ${width} by ${height}`, async ({
    page,
  }) => {
    const STEPS = 30;
    await page.setViewportSize({ width, height });
    await page.goto("/");

    const { seen, step } = await readAlong(page, STEPS);

    // Three screens of scroll, with what is under the drawing.
    expect(step * STEPS).toBeGreaterThan(2);
    expect(step * STEPS).toBeLessThan(3.5);
    for (const { told, signIn } of seen) {
      // Never two to read at once, in one place.
      expect(told.filter((part) => part > 0.5).length).toBeLessThan(2);
      // Signing in is one press away all along.
      expect(signIn).toBe(1);
    }
    // Those that come with the scroll stay for a third of a screen of it.
    for (const at of [1, 2, 3]) {
      const whole = seen.filter(({ told }) => told[at] === 1).length;
      expect(whole * step, TOLD[at]).toBeGreaterThan(1 / 3);
    }
    expect(seen.at(0)?.told).toEqual([1, 0, 0, 0]);
    expect(seen.at(-1)?.told).toEqual([0, 0, 0, 1]);
  });
}

for (const { kind, media } of [
  { kind: "who asks for less motion", media: { reducedMotion: "reduce" } },
  { kind: "who prints it", media: { media: "print" } },
] as const) {
  test(`the home page is all there at once for ${kind}`, async ({ page }) => {
    await page.emulateMedia(media);
    await page.goto("/");

    await expectStill(page);
    await expectAccessible(page);
  });
}

// Of the three, Firefox alone can be told not to know of it.
test("the home page is all there at once in a browser that ties no motion to the scroll", async ({
  browserName,
}) => {
  test.skip(browserName !== "firefox", "has no such setting");
  const browser = await firefox.launch({
    firefoxUserPrefs: { "layout.css.scroll-driven-animations.enabled": false },
  });
  const page = await browser.newPage({ ignoreHTTPSErrors: true });
  await page.goto(APP);

  const knows = await page
    .locator("html")
    .evaluate((html) =>
      html.ownerDocument.defaultView.CSS.supports("animation-timeline: view()"),
    );
  expect(knows).toBe(false);
  await expectStill(page);
  await browser.close();
});
