import { expect, test } from "@playwright/test";
import { scrollTo } from "../../../../e2e/home.ts";
import { capture } from "../drive.ts";

// Where the scroll is, and the sentence that is read there.
const MOMENTS = {
  en: [
    [0, "Share website prototypes"],
    [0.22, "Publish the folder"],
    [0.5, "The site has an address"],
    [0.75, "It opens to the people"],
    [1, "It opens to the people"],
  ],
  fr: [
    [0, "Partagez des prototypes"],
    [0.22, "Publiez le dossier"],
    [0.5, "Le site a sa propre adresse"],
    [0.75, "Il s’ouvre aux personnes"],
    [1, "Il s’ouvre aux personnes"],
  ],
} as const;

for (const colorScheme of ["light", "dark"] as const) {
  for (const language of ["en", "fr"] as const) {
    test.describe(`in ${language}, on a ${colorScheme} system`, () => {
      test.use({ colorScheme, locale: language });

      test("someone who comes for the first time folds the sheet into a box as they scroll, and reads what draftbox does", async ({
        page,
      }) => {
        await page.goto("/");
        // The letters have drawn themselves.
        await expect
          .poll(() =>
            page
              .locator("html")
              .evaluate(
                (html) =>
                  html.ownerDocument
                    .getAnimations()
                    .filter(
                      ({ playState, timeline }) =>
                        playState === "running" &&
                        timeline === html.ownerDocument.timeline,
                    ).length,
              ),
          )
          .toBe(0);
        for (const [part, text] of MOMENTS[language]) {
          await scrollTo(page, part);
          await expect(page.getByText(text)).toBeInViewport({ ratio: 1 });
          const moment = `${Math.round(part * 100)}`.padStart(3, "0");
          await capture(
            page,
            `home-${language}-${colorScheme}-${moment}`,
            "screen",
          );
        }
      });

      test("someone who asks for less motion reads it all at once, under the open box", async ({
        page,
      }) => {
        await page.emulateMedia({ reducedMotion: "reduce" });
        await page.goto("/");
        for (const [, text] of MOMENTS[language]) {
          await expect(page.getByText(text)).toBeVisible();
        }
        await capture(page, `home-${language}-${colorScheme}-still`);
      });
    });
  }
}
