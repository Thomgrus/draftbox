import { expect, test } from "@playwright/test";
import { capture, OWNER, signInAs } from "../drive.ts";

test("an owner creates a space, adds prototypes, deletes one, lets someone in, renames the space and deletes it", async ({
  page,
}, { project }) => {
  // The screens share the application: each has a space of its own name.
  const name = `Clients on a ${project.name}`;
  const renamed = `Customers on a ${project.name}`;
  await signInAs(page, OWNER);

  await page.getByLabel("Name").fill(name);
  await page.getByRole("button", { name: "Create the space" }).click();
  await page.getByLabel("Name").fill("Landing page");
  await page.getByRole("button", { name: "Add the prototype" }).click();
  const kept = page.getByRole("link", { name: "Landing page", exact: true });
  await expect(kept).toBeVisible();
  await page.getByLabel("Name").fill("Old pitch");
  await page.getByRole("button", { name: "Add the prototype" }).click();
  await capture(page, "space-prototypes");

  const old = page.getByRole("link", { name: "Old pitch", exact: true });
  await old.click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Old pitch");
  await page.getByRole("link", { name: "Delete the prototype" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Delete Old pitch?",
  );
  await capture(page, "prototype-deletion");
  const asked = page.url();
  await page.getByRole("link", { name: "Cancel" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Old pitch");
  await page.getByRole("link", { name: "Delete the prototype" }).click();
  await page.getByRole("button", { name: "Delete the prototype" }).click();
  await expect(old).toHaveCount(0);
  await expect(kept).toBeVisible();
  await capture(page, "prototype-deleted");
  // A second view of what was stored: the question has nothing to ask of.
  await page.goto(asked);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Page not found",
  );
  await page.goBack();

  await page.getByRole("link", { name: "Access", exact: true }).click();
  await page.getByLabel("E-mail address").fill("guest@example.com");
  await page.getByRole("button", { name: "Give access" }).click();
  await expect(
    page.getByRole("button", {
      name: "Remove guest@example.com from the whole space",
    }),
  ).toBeVisible();
  const told = page.getByRole("region");
  await expect(told).toBeFocused();
  await expect(told).toContainText("guest@example.com sees the whole space.");
  await capture(page, "space-access");

  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByLabel("Name").fill(renamed);
  await page.getByRole("button", { name: "Rename" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(renamed);
  await capture(page, "space-settings");

  // A second view of what was stored: the list of the spaces.
  await page.getByRole("link", { name: "All spaces" }).click();
  const listed = page.getByRole("link", { name: renamed });
  await expect(listed).toBeVisible();
  await capture(page, "spaces-listed");

  await listed.click();
  const space = page.url();
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("link", { name: "Delete the space" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    `Delete the space ${renamed}?`,
  );
  await expect(
    page.getByText("Its only prototype is deleted with it"),
  ).toBeVisible();
  await capture(page, "space-deletion");
  const question = page.url();
  await page.getByRole("link", { name: "Cancel" }).click();
  await expect(page.getByLabel("Name")).toHaveValue(renamed);
  await page.getByRole("link", { name: "Delete the space" }).click();
  await page.getByRole("button", { name: "Delete the space" }).click();
  await expect(page.getByRole("heading", { name: "My spaces" })).toBeVisible();
  await expect(listed).toHaveCount(0);
  await capture(page, "space-deleted");
  // A second view of what was stored: the space and the question are gone.
  for (const gone of [space, question]) {
    await page.goto(gone);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Page not found",
    );
  }
});
