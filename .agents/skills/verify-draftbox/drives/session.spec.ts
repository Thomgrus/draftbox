import { expect, test } from "@playwright/test";
import { prove } from "../../../../e2e/identity.ts";
import { capture, OWNER, signInAs } from "../drive.ts";

test("an owner whose session is over when they delete a space signs in again, and is asked again", async ({
  page,
  context,
}, { project }) => {
  const name = `Kept on a ${project.name}`;
  await signInAs(page, OWNER);
  await page.getByRole("link", { name: "Create a space" }).click();
  await page.getByLabel("Name").fill(name);
  await page.getByRole("button", { name: "Create the space" }).click();
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("link", { name: "Delete the space" }).click();
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toHaveText(`Delete the space ${name}?`);
  const question = page.url();
  await context.clearCookies();
  // Signing in says nothing at first, so that the page that goes on to it
  // by itself stays.
  const signIn = /\/sign-in\?return=/;
  await page.route(signIn, (route) => route.fulfill({ status: 204 }));

  const remove = page.getByRole("button", { name: "Delete the space" });
  await remove.click();
  await expect(heading).toHaveText("One moment");
  const goOn = page.getByRole("link", { name: "Go on" });
  await expect(goOn).toBeVisible({ timeout: 10_000 });
  await capture(page, "session-over-going-on");
  await page.unroute(signIn);
  await goOn.click();
  await prove(page, OWNER);

  await expect(page).toHaveURL(question);
  await expect(heading).toHaveText(`Delete the space ${name}?`);
  await capture(page, "session-over-asked-again");
  await remove.click();
  await expect(page.getByRole("link", { name })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "My spaces" })).toBeVisible();
});
