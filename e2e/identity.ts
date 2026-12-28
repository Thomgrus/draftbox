import { expect, type Page } from "@playwright/test";

// Fills the pages of the identity provider of this machine, where anyone
// is who they say they are, until it sends the browser back.
export async function prove(page: Page, email: string) {
  const login = page.locator('input[name="login"]');
  // The page gives it the focus once it shows. In WebKit, that would take
  // what is meant for the next field.
  await expect(login).toBeFocused();
  await login.fill(email);
  await page.locator('input[name="password"]').fill("any");
  await page.getByRole("button", { name: "Sign-in" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
}
