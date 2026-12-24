import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { APP } from "../playwright.config.ts";

// What the pages of the application complained of in the console, a file
// one could not load or a rule of its own it broke: nothing, on a page that
// is as meant. Not what the identity provider's pages complain of.
function complaints(page: Page) {
  const heard: string[] = [];
  page.on("console", (message) => {
    const ours = message.location().url.startsWith(APP);
    if (message.type() === "error" && ours) heard.push(message.text());
  });
  page.on("pageerror", (error) => heard.push(String(error)));
  return heard;
}

// Has axe look for what keeps someone from using the page.
async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);
}

for (const colorScheme of ["light", "dark"] as const) {
  for (const locale of ["en-GB", "fr-FR"]) {
    test.describe(`in ${locale}, on a ${colorScheme} system`, () => {
      test.use({ colorScheme, locale });

      test("the home page and the page of an address with nothing can be used by everyone", async ({
        page,
      }) => {
        const heard = complaints(page);

        await page.goto("/");
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await expectAccessible(page);
        expect(heard).toEqual([]);
        const missing = await page.goto("/nowhere");
        await expectAccessible(page);

        // Some browsers tell of the page itself, which is not found: of
        // that at most, so not of a file the page could not load too.
        expect(missing?.status()).toBe(404);
        expect(heard.filter((text) => !text.includes("404"))).toEqual([]);
        expect(heard.length).toBeLessThanOrEqual(1);
      });
    });
  }
}

test.describe("someone whose browser prefers French", () => {
  test.use({ locale: "fr-FR", colorScheme: "light" });

  test("reads the pages in French, and in English once they choose it", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("lang", "fr");
    await expect(
      page.getByRole("link", { name: "Se connecter" }),
    ).toBeVisible();

    await page.getByRole("button", { name: "English" }).click();

    await expect(page).toHaveURL(`${APP}/`);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
  });

  test("gets the dark look when they choose it, whatever their system asks for, then the look of their system again", async ({
    page,
  }) => {
    // The colours the styles give the page under each look.
    const LIGHT = "rgb(246, 245, 249)";
    const DARK = "rgb(22, 21, 28)";
    const body = page.locator("body");
    await page.goto("/nowhere");
    await expect(body).toHaveCSS("background-color", LIGHT);

    await page.getByRole("button", { name: "Sombre" }).click();

    await expect(page).toHaveURL(`${APP}/nowhere`);
    await expect(page.getByRole("button", { name: "Sombre" })).toHaveAttribute(
      "aria-current",
      "true",
    );
    await expect(body).toHaveCSS("background-color", DARK);
    await expectAccessible(page);

    await page.getByRole("button", { name: "Système" }).click();

    await expect(body).toHaveCSS("background-color", LIGHT);
  });
});

test("someone signs in from the home page, sees who they are, and signs out", async ({
  page,
}) => {
  const heard = complaints(page);
  await page.goto("/");

  await page.getByRole("link", { name: "Sign in" }).click();
  await page.locator('input[name="login"]').fill("owner@example.com");
  await page.locator('input[name="password"]').fill("any");
  await page.getByRole("button", { name: "Sign-in" }).click();
  await page.getByRole("button", { name: "Continue" }).click();

  await expect(page).toHaveURL(`${APP}/`);
  await expect(
    page.getByText("You are signed in as owner@example.com."),
  ).toBeVisible();
  await expectAccessible(page);

  await page.getByRole("button", { name: "Sign out" }).click();

  await expect(page).toHaveURL(`${APP}/`);
  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
  expect(heard).toEqual([]);
});
