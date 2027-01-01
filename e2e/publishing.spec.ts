import { expect, type Page, test } from "@playwright/test";
import { folderOf, onPrototypePage, unfold } from "./publishing.ts";

const PAGE = `<!doctype html>
<link rel="stylesheet" href="css/style.css">
<h1>Hero</h1>`;
const STYLE = "h1 { color: rgb(0, 128, 0); }";
const PRICING = "<!doctype html><h1>Pricing</h1>";
const RESTYLED = "h1 { color: rgb(128, 0, 0); }";

// How the page writes the size of files this small.
const sizeOf = (...files: string[]) =>
  `${files.reduce((size, file) => size + Buffer.byteLength(file), 0)} bytes`;

// What the page lists of its versions, a row each, the newest first.
const versions = (page: Page) =>
  page.locator("#versions").getByRole("listitem");

test("an owner publishes the folder of a site from the page of a prototype, then a changed one, after a folder that is not taken, is told when nothing changed, and publishes once more from the page that answers a share that is not taken", async ({
  page,
}, testInfo) => {
  const { complaints, site, discard } = await onPrototypePage(page, "Publish");
  const folder = page.getByLabel("Folder of the site");
  const publish = page.getByRole("button", { name: "Publish" });
  await expect(folder).toBeVisible();
  await expect(page.getByText(/takes a browser that runs/)).toBeHidden();

  // A folder with no entry page is not read, and not sent.
  await folder.setInputFiles(
    folderOf(testInfo.outputPath("no-entry"), { "page.html": PAGE }),
  );
  await publish.click();

  await expect(page.getByRole("alert")).toHaveText(
    "The folder has no index.html file at its root.",
  );
  await expect(folder).toHaveAttribute("aria-invalid", "true");
  await expect(publish).toBeFocused();
  await expect(page.getByText(/^No version is published yet/)).toBeVisible();

  // The folder is the root of the site, and what a system hides in it
  // stays out.
  await folder.setInputFiles(
    folderOf(testInfo.outputPath("landing"), {
      "index.html": PAGE,
      "css/style.css": STYLE,
      "pricing/index.html": PRICING,
      ".DS_Store": "left by a system",
      ".git/config": "[core]",
    }),
  );
  await publish.click();

  // Where the page is read again from: what it says of the version, with
  // the form folded, ready for the next folder.
  await expect(page.getByRole("region", { name: "online" })).toBeFocused();
  await expect(page.getByRole("region")).toHaveText("Version 1 is online.");
  await expect(page).toHaveURL(/#version-1$/);
  await expect(publish).toBeHidden();
  await expect(versions(page)).toHaveText([
    new RegExp(`^Version 1.*${sizeOf(PAGE, STYLE, PRICING)}$`),
  ]);
  await unfold(page);
  await expect(page.getByRole("region")).toBeHidden();
  await expect(folder).toBeEnabled();

  // What was published is what the address of the prototype serves.
  const visit = await page.context().newPage();
  await visit.goto(`${site}/`);
  await expect(visit.getByRole("heading")).toHaveText("Hero");
  await expect(visit.getByRole("heading")).toHaveCSS("color", "rgb(0, 128, 0)");
  const hidden = await visit.goto(`${site}/.git/config`);
  expect(hidden?.status()).toBe(404);
  await visit.close();

  // The same folder again makes no version, and the page says so.
  await folder.setInputFiles(testInfo.outputPath("landing"));
  await publish.click();

  const status = page.locator("#publish").getByRole("status");
  await expect(status).toHaveText(
    "Nothing changed: the version online already has these very files.",
  );
  await expect(publish).toBeFocused();
  await expect(versions(page)).toHaveCount(1);

  // One file changed, the others gone: the next version.
  await folder.setInputFiles(
    folderOf(testInfo.outputPath("landing"), {
      "index.html": PAGE,
      "css/style.css": RESTYLED,
    }),
  );
  await publish.click();

  await expect(versions(page)).toHaveText([
    new RegExp(`^Version 2.*${sizeOf(PAGE, RESTYLED)}$`),
    new RegExp(`^Version 1.*${sizeOf(PAGE, STYLE, PRICING)}$`),
  ]);

  // The page that answers a form that is not taken publishes too, and
  // then leaves for the page of the prototype, got as any page is: read
  // again, it sends no form again.
  const [own] = page.url().split("#");
  await page.getByLabel("E-mail address").fill("owner@example.com");
  await page.getByRole("button", { name: "Give access" }).click();
  await expect(page).toHaveURL(/\/access$/);
  await unfold(page);
  await folder.setInputFiles(
    folderOf(testInfo.outputPath("landing"), { "index.html": PAGE }),
  );
  await publish.click();

  await expect(versions(page)).toHaveCount(3);
  expect(page.url()).toBe(`${own}#version-3`);
  const again = await page.reload();
  expect(again?.request().method()).toBe("GET");
  await expect(versions(page)).toHaveCount(3);

  await discard();
  // Some browsers write down the answer to the share that is not taken.
  expect(complaints.filter((said) => !said.includes("422"))).toEqual([]);
});
