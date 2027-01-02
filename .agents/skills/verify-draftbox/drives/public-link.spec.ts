import { expect, type Page, test } from "@playwright/test";
import { agentOpenedAt } from "../../../../e2e/agent.ts";
import { prove } from "../../../../e2e/identity.ts";
import { folderOf } from "../../../../e2e/publishing.ts";
import { allow, capture, deleteSpace, OWNER, signInAs } from "../drive.ts";

const heading = (page: Page) => page.getByRole("heading", { level: 1 });

// Ends what every application may do for who is signed in, whatever an
// earlier drive had them allow.
async function revokeAll(page: Page) {
  await page.goto("/agents");
  const entries = page.locator(".agent details");
  for (let left = await entries.count(); left > 0; left -= 1) {
    await entries.first().locator("summary").click();
    await entries.first().getByRole("button").click();
    await expect(entries).toHaveCount(left - 1);
  }
}

test("an owner opens a prototype to anyone who has its link, after a page that says what it does, and makes it private again", async ({
  page,
  browser,
}, testInfo) => {
  await signInAs(page, OWNER);
  await revokeAll(page);
  await page.goto("/");
  await page.getByRole("link", { name: "Create a space" }).click();
  await page.getByLabel("Name").fill(`Public on a ${testInfo.project.name}`);
  await page.getByRole("button", { name: "Create the space" }).click();
  await expect(heading(page)).toHaveText(/^Public on/);
  const space = page.url();
  await page.getByRole("link", { name: "Add a prototype" }).click();
  await page.getByLabel("Name").fill("Landing page");
  await page.getByRole("button", { name: "Add the prototype" }).click();
  const prototype = page.url();
  const site = await page.locator("code").innerText();
  const open = page.getByRole("link", { name: "Open it to anyone" });
  await expect(page.getByText("Nobody but you can open it.")).toBeVisible();
  await capture(page, "public-link-private");

  // Nothing changes until the question is answered.
  await open.click();
  await expect(heading(page)).toHaveText("Make Landing page public?");
  await expect(page.locator("code")).toHaveText(site);
  await capture(page, "public-link-ask");
  await page.getByRole("link", { name: "Cancel" }).click();
  await expect(page).toHaveURL(prototype);

  // An application that can publish for the owner is named.
  await allow(page, agentOpenedAt("com.example.agent:/callback"));
  await page.goto(prototype);
  await open.click();
  await expect(page.getByRole("main")).toContainText("Example Agent");
  await capture(page, "public-link-ask-applications");

  const makePublic = page.getByRole("button", { name: "Make public" });
  await makePublic.click();
  await expect(page).toHaveURL(`${prototype}#open-to`);
  const told = page.getByText("Anyone who has the link can open it");
  await expect(told).toBeVisible();
  await capture(page, "public-link-public");

  // Who was never invited is not told the name of the prototype.
  const context = await browser.newContext(testInfo.project.use);
  const visitor = await context.newPage();
  await visitor.goto(site);
  await expect(heading(visitor)).toHaveText("Nothing is published yet");
  await expect(visitor.getByRole("main")).not.toContainText("Landing page");
  await capture(visitor, "public-link-unpublished");

  await page.getByLabel("Folder of the site").setInputFiles(
    folderOf(testInfo.outputPath("site"), {
      "index.html": "<!doctype html><title>Site</title><h1>It opens</h1>",
    }),
  );
  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByRole("region")).toBeFocused();
  await capture(page, "public-link-public-published");

  const answer = await visitor.goto(site);
  expect(answer?.status()).toBe(200);
  await expect(visitor).toHaveURL(site);
  await expect(heading(visitor)).toHaveText("It opens");
  expect(await context.cookies()).toEqual([]);
  await visitor.goto(`${site}nowhere`);
  await expect(heading(visitor)).toHaveText("No page to show here");
  await capture(visitor, "public-link-no-page");
  await visitor.getByRole("link", { name: "Open the prototype" }).click();
  await expect(heading(visitor)).toHaveText("It opens");

  // Where the prototype is listed says so, and where the accesses are.
  await page.goto(space);
  const listed = page.getByRole("listitem");
  await expect(listed).toContainText("Landing page");
  await expect(listed).toContainText("Public");
  await capture(page, "public-link-space");
  await page.getByRole("link", { name: "Access", exact: true }).click();
  const line = page.getByText("Anyone who has the link can open Landing page.");
  await expect(line).toBeVisible();
  await capture(page, "public-link-access");
  await line.getByRole("link").click();
  await expect(page).toHaveURL(prototype);
  await page.goto("/");
  await expect(listed.filter({ hasText: "Public on a" })).toContainText(
    "1 public",
  );
  await capture(page, "public-link-spaces");

  // The page that asks tells an owner who comes back that it is done.
  await page.goto(`${prototype}/public`);
  await expect(heading(page)).toHaveText("Landing page is public");
  await capture(page, "public-link-already");
  await page.getByRole("button", { name: "Back to private" }).click();
  await expect(page.getByText("Nobody but you can open it.")).toBeVisible();
  await capture(page, "public-link-private-again");

  await visitor.reload();
  await prove(visitor, "stranger@example.com");
  await expect(heading(visitor)).toHaveText(
    "Nothing to open here with this account",
  );
  await context.close();

  await revokeAll(page);
  await deleteSpace(page, space);
});
