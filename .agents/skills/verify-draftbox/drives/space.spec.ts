import { expect, test } from "@playwright/test";
import { folderOf } from "../../../../e2e/publishing.ts";
import { capture, OWNER, signInAs } from "../drive.ts";

test("an owner creates a space, adds prototypes, deletes one, lets someone in who finds what is published, renames the space and deletes it", async ({
  page,
  browser,
}, testInfo) => {
  const { project } = testInfo;
  // The screens share the application: each has a space of its own name.
  const name = `Clients on a ${project.name}`;
  const renamed = `Customers on a ${project.name}`;
  await signInAs(page, OWNER);

  await page.getByRole("link", { name: "Create a space" }).click();
  await capture(page, "space-new");
  await page.getByLabel("Name").fill("   ");
  await page.getByRole("button", { name: "Create the space" }).click();
  await expect(
    page.getByRole("link", { name: "Enter a name for the space." }),
  ).toBeVisible();
  await capture(page, "space-new-refused");
  await page.getByLabel("Name").fill(name);
  await page.getByRole("button", { name: "Create the space" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
  await capture(page, "space-empty");

  const space = page.url();
  const add = async (label: string) => {
    await page.goto(space);
    await page.getByRole("link", { name: "Add a prototype" }).click();
    await page.getByLabel("Name").fill(label);
    await page.getByRole("button", { name: "Add the prototype" }).click();
    // Its own page, where it is published.
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(label);
  };
  await add("Landing page");
  await page.getByLabel("Folder of the site").setInputFiles(
    folderOf(testInfo.outputPath("site"), {
      "index.html": "<!doctype html><h1>Landing</h1>",
    }),
  );
  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByRole("region")).toBeFocused();
  await add("Newsletter");
  await add("Old pitch");
  await page.goto(space);
  const kept = page.getByRole("listitem").filter({ hasText: "Landing page" });
  await expect(kept).toContainText("Version 1");
  const old = page.getByRole("listitem").filter({ hasText: "Old pitch" });
  await expect(old).toContainText("Nothing published");
  await capture(page, "space-prototypes");

  // From the end of its row, far from its name.
  const row = await old.boundingBox();
  await old.click({ position: { x: (row?.width ?? 0) - 10, y: 10 } });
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

  const guests = await browser.newContext(project.use);
  const guest = await guests.newPage();
  await signInAs(guest, "guest@example.com");
  const shared = guest.getByRole("listitem").filter({ hasText: name });
  await expect(shared).toContainText("2 prototypes");
  await expect(shared).toContainText("Published on");
  await capture(guest, "spaces-shared");
  await shared.click();
  await expect(guest.getByRole("link", { name: "Landing page" })).toBeVisible();
  // Its site has nothing to show yet: there is no link to it.
  await expect(guest.getByText("Newsletter")).toBeVisible();
  await expect(guest.getByRole("link", { name: "Newsletter" })).toHaveCount(0);
  await capture(guest, "space-shared");
  await guests.close();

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
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("link", { name: "Delete the space" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    `Delete the space ${renamed}?`,
  );
  await expect(
    page.getByText("Its 2 prototypes are deleted with it"),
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

test("someone with whom nothing is shared is told what to do, under the address they signed in with", async ({
  page,
}) => {
  await signInAs(page, "nobody@example.com");

  await expect(
    page.getByText("Nothing is shared with nobody@example.com."),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Create a space" })).toHaveCount(
    0,
  );
  await capture(page, "spaces-nothing-shared");
});
