// What every page of the application is held to in a browser.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { APP } from "../playwright.config.ts";

// Where the pages of the application complained in the console, of a file
// one could not load or of a rule of its own it broke: nowhere, on a page
// that is as meant. Not what the identity provider's pages complain of.
export function complaints(page: Page) {
  const heard: string[] = [];
  page.on("console", (message) => {
    const { url } = message.location();
    if (message.type() === "error" && url.startsWith(APP)) heard.push(url);
  });
  page.on("pageerror", () => heard.push(page.url()));
  return heard;
}

// What axe asks of a target when it is told to: as much room as a finger
// takes, more than what WCAG asks at level AA, be it by its own size or by
// what is left around it. A link in a sentence is as tall as its line.
const ROOMY = {
  enabled: true,
  checks: {
    "target-size": { options: { minSize: 44 } },
    "target-offset": { options: { minOffset: 44 } },
  },
};

// Has axe look for what keeps someone from using the page, and for targets
// that are hard to press. The page is no wider than its screen either.
export async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .options({ rules: { "target-size": ROOMY } })
    .analyze();
  expect(violations).toEqual([]);
  const beside = await page
    .locator("html")
    .evaluate((html) => html.scrollWidth - html.clientWidth);
  expect(beside).toBe(0);
}
