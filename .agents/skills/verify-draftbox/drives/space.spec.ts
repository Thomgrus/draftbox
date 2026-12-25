import { expect, test } from "@playwright/test";
import { capture, OWNER, signInAs } from "../drive.ts";

test("an owner creates a space, adds a prototype, lets someone in and renames the space", async ({
  page,
}, { project }) => {
  // The screens share the application: each has a space of its own name.
  const name = `Clients on a ${project.name}`;
  const renamed = `Customers on a ${project.name}`;
  await signInAs(page, OWNER);

  await page.getByLabel("Name").fill(name);
  await page.getByRole("button", { name: "Create the space" }).click();
  await page.getByLabel("Label").fill("Landing page");
  await page.getByRole("button", { name: "Add the prototype" }).click();
  await expect(page.getByRole("link", { name: "Landing page" })).toBeVisible();
  await capture(page, "space-prototypes");

  await page.getByRole("link", { name: "Access", exact: true }).click();
  await page.getByLabel("E-mail address").fill("guest@example.com");
  await page.getByRole("button", { name: "Give access" }).click();
  await expect(
    page.getByRole("button", {
      name: "Remove guest@example.com from the whole space",
    }),
  ).toBeVisible();
  await capture(page, "space-access");

  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByLabel("Name").fill(renamed);
  await page.getByRole("button", { name: "Rename" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(renamed);
  await capture(page, "space-settings");

  // A second view of what was stored: the list of the spaces.
  await page.getByRole("link", { name: "All spaces" }).click();
  await expect(page.getByRole("link", { name: renamed })).toBeVisible();
  await capture(page, "spaces-listed");
});
