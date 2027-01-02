import { expect, firefox, type Page, test } from "@playwright/test";
import { APP } from "../playwright.config.ts";
import { expectAccessible } from "./accessible.ts";
import { scrollTo } from "./home.ts";

// What is read on the page, in its order: the first words, then a sentence
// at each step.
const TOLD = [
  "Share website prototypes",
  "Publish the folder",
  "The site has an address",
  "It opens to the people",
];

// How much of each can be read where the page is, 1 when it is there in full
// and 0 when it is off the screen, and how much of the button to sign in. One
// question for all: a step of the scroll asks it.
function readNow(page: Page) {
  return page.locator("html").evaluate((html, texts) => {
    const view = html.ownerDocument.defaultView;
    const signIn = html.querySelector('a[href="/sign-in"]');
    const shown = (one: typeof signIn | undefined) => {
      if (!one) return 0;
      const { top, bottom } = one.getBoundingClientRect();
      if (top < 0 || bottom > view.innerHeight) return 0;
      // The first words fade with what holds them.
      const around = one.closest(".words") ?? one;
      return Number(view.getComputedStyle(around).opacity);
    };
    const told = texts.map((text) =>
      shown(
        [...html.querySelectorAll("h1, p")].find((one) =>
          one.textContent.startsWith(text),
        ),
      ),
    );
    return { told, signIn: shown(signIn) };
  }, TOLD);
}

// How many screens the whole scroll is.
function screensOf(page: Page) {
  return page
    .locator("html")
    .evaluate((html) => html.scrollHeight / html.clientHeight - 1);
}

// Whether the browser of the page ties motion to the scroll.
function tiesMotion(page: Page) {
  return page
    .locator("html")
    .evaluate((html) =>
      html.ownerDocument.defaultView.CSS.supports("animation-timeline: view()"),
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

    expect(await tiesMotion(page)).toBe(true);
    const screens = await screensOf(page);
    const seen: Awaited<ReturnType<typeof readNow>>[] = [];
    for (let at = 0; at <= STEPS; at += 1) {
      await scrollTo(page, at / STEPS);
      seen.push(await readNow(page));
    }

    // Three screens of scroll, with what is under the drawing.
    expect(screens).toBeGreaterThan(2);
    expect(screens).toBeLessThan(3.5);
    for (const { told, signIn } of seen) {
      // Never two to read at once, in one place.
      expect(told.filter((part) => part > 0.5).length).toBeLessThan(2);
      // Signing in is one press away all along.
      expect(signIn).toBe(1);
    }
    // Those that come with the scroll stay for a third of a screen of it.
    for (const at of [1, 2, 3]) {
      const whole = seen.filter(({ told }) => told[at] === 1).length;
      expect((whole * screens) / STEPS, TOLD[at]).toBeGreaterThan(1 / 3);
    }
    expect(seen.at(0)?.told).toEqual([1, 0, 0, 0]);
    expect(seen.at(-1)?.told).toEqual([0, 0, 0, 1]);
  });
}

// What the page says instead where no prototype may be public, which the
// installation of these tests lets be.
const NONE_PUBLIC = {
  en: {
    first:
      "Each prototype gets an address of its own, open only to those you invite.",
    last: "It opens to the people you invite. An agent can propose to share it, and you are the one who confirms.",
  },
  fr: {
    first:
      "Chaque prototype a sa propre adresse, ouverte aux seules personnes que vous invitez.",
    last: "Il s’ouvre aux personnes que vous invitez. Un agent peut proposer de le partager, et c’est vous qui confirmez.",
  },
} as const;

// Short ones first, as a laptop has at 200 %, or a phone on its side: where
// the scroll moves something, and right under. Then those of a phone, where
// the words are under the drawing.
const SIZES = [
  [576, 320],
  [640, 330],
  [683, 325],
  [800, 330],
  [720, 340],
  [640, 360],
  [667, 375],
  [844, 340],
  [640, 416],
  [768, 320],
  [320, 480],
  [320, 568],
  [390, 664],
  [540, 720],
] as const;

for (const language of ["en", "fr"] as const) {
  for (const publicLinks of [true, false]) {
    test.describe(`in ${language}, where a prototype ${publicLinks ? "may" : "may not"} be public`, () => {
      test.use({ locale: language });

      test("each sentence of the home page has room, under what is over it", async ({
        page,
      }) => {
        await page.goto("/");
        if (!publicLinks) {
          const { first, last } = NONE_PUBLIC[language];
          for (const [which, text] of [
            [".words p", first],
            [".opened", last],
          ] as const) {
            await page.locator(which).evaluate((one, said) => {
              one.textContent = said;
            }, text);
          }
        }
        for (const [width, height] of SIZES) {
          const size = `${width} by ${height}`;
          await page.setViewportSize({ width, height });
          const moves = (await screensOf(page)) > 2;
          if (moves) await scrollTo(page, 0);

          const name = await page.locator(".logo").boundingBox();
          const title = await page.locator("h1").boundingBox();
          const signIn = await page.locator(".button.main").boundingBox();
          if (!name || !title || !signIn) throw new Error("nothing is shown");
          expect(title.y, size).toBeGreaterThanOrEqual(name.y + name.height);
          if (!moves) continue;
          expect(signIn.y + signIn.height, size).toBeLessThanOrEqual(height);
          if (width > height) continue;
          for (const [part, sentence] of [
            [0, "h1"],
            [0.22, ".published"],
            [0.5, ".addressed"],
            [0.75, ".opened"],
          ] as const) {
            await scrollTo(page, part);
            const over = await page.locator(sentence).evaluate((one) => {
              const faces = [
                ...one.ownerDocument.querySelectorAll(".inside, .outside"),
              ].map((face) => face.getBoundingClientRect().bottom);
              return one.getBoundingClientRect().top - Math.max(...faces);
            });
            expect(over, `${sentence} on ${size}`).toBeGreaterThanOrEqual(0);
          }
        }
      });
    });
  }
}

test("the way past the head of the home page is over it, for who comes by the keyboard", async ({
  page,
}) => {
  await page.goto("/");
  const skip = page.getByRole("link", { name: "Skip to content" });
  await skip.focus();

  // Nothing is over any of it, where the name of draftbox is either.
  const covered = await skip.evaluate((link) => {
    const { x, y, width, height } = link.getBoundingClientRect();
    return [0.1, 0.3, 0.5, 0.7, 0.9].filter(
      (part) =>
        link.ownerDocument.elementFromPoint(
          x + width * part,
          y + height / 2,
        ) !== link,
    );
  });
  expect(covered).toEqual([]);
  await skip.click();
  await expect(page).toHaveURL(/#main$/);
});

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
  await using browser = await firefox.launch({
    firefoxUserPrefs: { "layout.css.scroll-driven-animations.enabled": false },
  });
  const page = await browser.newPage({ ignoreHTTPSErrors: true });
  await page.goto(APP);

  expect(await tiesMotion(page)).toBe(false);
  await expectStill(page);
});
