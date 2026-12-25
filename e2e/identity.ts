import type { Page } from "@playwright/test";

// Fills the pages of the identity provider of this machine, where anyone
// is who they say they are, until it sends the browser back.
export async function prove(page: Page, email: string) {
  await page.locator('input[name="login"]').fill(email);
  await page.locator('input[name="password"]').fill("any");
  await page.getByRole("button", { name: "Sign-in" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
}
