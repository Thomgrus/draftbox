import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { APP } from "../playwright.config.ts";
import { prove } from "./identity.ts";

// Where the pages of the application complained in the console, of a file
// one could not load or of a rule of its own it broke: nowhere, on a page
// that is as meant. Not what the identity provider's pages complain of.
function complaints(page: Page) {
  const heard: string[] = [];
  page.on("console", (message) => {
    const { url } = message.location();
    if (message.type() === "error" && url.startsWith(APP)) heard.push(url);
  });
  page.on("pageerror", () => heard.push(page.url()));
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

        // Some browsers tell of the page itself, which is not found, and
        // that is all: a file the page could not load would be told of
        // at its own address.
        expect(missing?.status()).toBe(404);
        expect(heard.filter((at) => at !== `${APP}/nowhere`)).toEqual([]);
      });

      test("the page of the spaces can be used by everyone, also when it tells of a name it did not take", async ({
        page,
      }) => {
        const heard = complaints(page);
        await page.goto("/sign-in");
        await prove(page, "owner@example.com");
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await expectAccessible(page);

        // Spaces alone pass what the browser asks of the field, and are
        // no name.
        await page.getByRole("textbox").fill("   ");
        await page.getByRole("textbox").press("Enter");

        await expect(page).toHaveTitle(/^Err(o|eu)r/);
        // What is wrong is where reading starts.
        await expect(page.getByRole("region")).toBeFocused();
        await expect(page.getByRole("textbox")).toHaveAttribute(
          "aria-invalid",
          "true",
        );
        await expectAccessible(page);
        // The page is told of at its own address for the status it has.
        expect(heard.filter((at) => at !== `${APP}/spaces`)).toEqual([]);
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

test("someone signs in from the home page, creates a space, finds it listed, and signs out", async ({
  page,
  browserName,
}) => {
  const heard = complaints(page);
  const name = `Pitch for ${browserName}`;
  await page.goto("/");

  await page.getByRole("link", { name: "Sign in" }).click();
  await prove(page, "owner@example.com");

  await expect(page).toHaveURL(`${APP}/`);
  await expect(page.getByRole("heading", { name: "My spaces" })).toBeVisible();
  await expect(
    page.getByRole("listitem").filter({ hasText: name }),
  ).toHaveCount(0);

  await page.getByRole("textbox", { name: "Name" }).fill(name);
  await page.getByRole("button", { name: "Create the space" }).click();

  await expect(page).toHaveURL(`${APP}/`);
  await expect(
    page.getByRole("listitem").filter({ hasText: name }),
  ).toContainText("Created on");

  await page.getByRole("button", { name: "Sign out" }).click();

  await expect(page).toHaveURL(`${APP}/`);
  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
  expect(heard).toEqual([]);
});

test("someone who may not create spaces is offered no way to", async ({
  page,
}) => {
  await page.goto("/sign-in");
  await prove(page, "guest@example.com");

  await expect(page.getByRole("heading", { name: "My spaces" })).toBeVisible();
  await expect(page.getByText("You have no space yet.")).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveCount(0);
});
