import { expect, type Page, test } from "@playwright/test";
import { prove } from "../../../../e2e/identity.ts";
import { folderOf } from "../../../../e2e/publishing.ts";
import { capture, deleteSpace, OWNER, signInAs } from "../drive.ts";

const heading = (page: Page) => page.getByRole("heading", { level: 1 });

test("someone who opens a prototype with the wrong account is told so, changes it, and arrives", async ({
  page,
  browser,
}, testInfo) => {
  const { name } = testInfo.project;
  await signInAs(page, OWNER);
  await page.getByRole("link", { name: "Create a space" }).click();
  await page.getByLabel("Name").fill(`Refused on a ${name}`);
  await page.getByRole("button", { name: "Create the space" }).click();
  await page.getByRole("link", { name: "Add a prototype" }).click();
  await page.getByLabel("Name").fill("Landing page");
  await page.getByRole("button", { name: "Add the prototype" }).click();
  const site = await page.locator("code").innerText();
  const id = new URL(site).hostname.split(".", 1).join("");
  const settings = page.url();
  await page.getByLabel("E-mail address").fill("right@example.com");
  await page.getByRole("button", { name: "Give access" }).click();

  // Its owner goes there before anything is published.
  await page.goto(site);
  await expect(heading(page)).toHaveText("Nothing is published yet");
  await expect(page.getByRole("main")).toContainText("Landing page");
  await capture(page, "visit-unpublished");

  await page.goto(settings);
  await page.getByLabel("Folder of the site").setInputFiles(
    folderOf(testInfo.outputPath("site"), {
      "index.html": "<!doctype html><title>Site</title><h1>It opens</h1>",
    }),
  );
  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByRole("region")).toBeFocused();

  const context = await browser.newContext(testInfo.project.use);
  const visitor = await context.newPage();
  const visited = new RegExp(`/visits/${id}$`);
  await visitor.goto(`${site}pricing/`);
  await prove(visitor, "wrong@example.com");
  await expect(visitor).toHaveURL(visited);
  await expect(heading(visitor)).toHaveText(
    "Nothing to open here with this account",
  );
  await capture(visitor, "visit-wrong-account");
  const told = await visitor.getByRole("main").innerText();

  // A prototype that does not exist is told of in the same words.
  await visitor.goto(site.replace(id, "p1aaaaaaaaaa"));
  await expect(visitor).toHaveURL(/\/visits\/p1aaaaaaaaaa$/);
  expect(await visitor.getByRole("main").innerText()).toBe(told);

  // Giving up at the identity provider leaves them who they were.
  await visitor.goto(site);
  await visitor.getByRole("link", { name: "Change account" }).click();
  await visitor.getByRole("link", { name: "Cancel" }).click();
  await expect(heading(visitor)).toHaveText("Sign-in did not finish");
  await expect(visitor.getByLabel("Account: wrong@example.com")).toBeVisible();
  await capture(visitor, "sign-in-unfinished");

  // Trying again still asks which account.
  await visitor.getByRole("link", { name: "Try again" }).click();
  await prove(visitor, "right@example.com");
  await expect(visitor).toHaveURL(site);
  await expect(heading(visitor)).toHaveText("It opens");

  await visitor.goto(`${site}nowhere`);
  await expect(heading(visitor)).toHaveText("No page to show here");
  await capture(visitor, "visit-no-page");
  await visitor.getByRole("link", { name: "Open the prototype" }).click();
  await expect(heading(visitor)).toHaveText("It opens");
  await context.close();
  await deleteSpace(page, settings.replace(/\/prototypes\/.*$/, ""));
});

for (const colorScheme of ["light", "dark"] as const) {
  for (const locale of ["en-GB", "fr-FR"]) {
    test.describe(`in ${locale}, on a ${colorScheme} system`, () => {
      test.use({ colorScheme, locale });

      test("the pages of who is stopped are in their language and look", async ({
        page,
      }) => {
        const look = `${locale}-${colorScheme}`;
        const site = "https://p1aaaaaaaaaa.prototypes.localhost:9543/";
        await page.goto("/visits/p1aaaaaaaaaa");
        await capture(page, `visit-signed-out-${look}`);

        await page.goto(site);
        await page.getByRole("link", { name: "Cancel" }).click();
        await expect(page).toHaveURL(/\/sign-in\/unfinished\?prototype=/);
        await capture(page, `sign-in-unfinished-${look}`);

        // Try again: back to the identity provider, then to the site.
        await page
          .getByRole("link", { name: /^(Try again|Réessayer)$/ })
          .click();
        await prove(page, "a.rather.long.address@example.com");
        await expect(page).toHaveURL(/\/visits\/p1aaaaaaaaaa$/);
        await capture(page, `visit-wrong-account-${look}`);

        await page.goto("/failed?prototype=p1aaaaaaaaaa");
        await capture(page, `visit-failed-${look}`);
      });
    });
  }
}
