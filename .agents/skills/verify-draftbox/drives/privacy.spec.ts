import { expect, test } from "@playwright/test";
import { capture } from "../drive.ts";

for (const colorScheme of ["light", "dark"] as const) {
  for (const { locale, name, here } of [
    { locale: "en-GB", name: "Privacy", here: "On this installation" },
    {
      locale: "fr-FR",
      name: "Confidentialité",
      here: "Sur cette installation",
    },
  ]) {
    test.describe(`in ${locale}, on a ${colorScheme} system`, () => {
      test.use({ colorScheme, locale });

      test("someone who is not signed in reads about privacy from the foot of the home page", async ({
        page,
      }) => {
        await page.goto("/");
        await capture(page, `privacy-link-${locale}-${colorScheme}`);
        await page.getByRole("link", { name }).click();

        await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
        await expect(page.getByRole("heading", { name: here })).toBeVisible();
        for (const address of await page
          .getByRole("link", { name: "privacy@example.com" })
          .all()) {
          await expect(address).toHaveAttribute(
            "href",
            "mailto:privacy@example.com",
          );
        }
        await capture(page, `privacy-${locale}-${colorScheme}`);
      });
    });
  }
}
