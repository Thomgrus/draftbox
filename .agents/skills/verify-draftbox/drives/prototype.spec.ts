import { expect, test } from "@playwright/test";
import { folderOf } from "../../../../e2e/publishing.ts";
import { capture, OWNER, signInAs } from "../drive.ts";

// Where the application of a drive has a browser send a content, and
// where the page asks which contents are missing.
const UPLOAD = /\/draftbox\/[a-z0-9]{12}\/[0-9a-f]{64}\?/;
const PREPARE = /\/versions\/prepare$/;

test("an owner finds the address, the versions and the shares of a prototype on its page, and publishes versions from it", async ({
  page,
}, testInfo) => {
  const { project } = testInfo;
  await signInAs(page, OWNER);
  await page.getByRole("link", { name: "Create a space" }).click();
  await page.getByLabel("Name").fill(`Releases on a ${project.name}`);
  await page.getByRole("button", { name: "Create the space" }).click();
  await page.getByRole("link", { name: "Add a prototype" }).click();
  await page.getByLabel("Label").fill("Landing page");
  await page.getByRole("button", { name: "Add the prototype" }).click();

  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Landing page",
  );
  await expect(page.getByText("No version is published yet.")).toBeVisible();
  await expect(
    page.getByText("It is shared with nobody on its own."),
  ).toBeVisible();
  await capture(page, "prototype-empty");

  // One click on the address selects all of it, and it is where the link
  // leads.
  const address = page.locator("code");
  await address.click();
  const selected = await page.evaluate(() => String(getSelection()));
  expect(selected).toBe(await address.textContent());
  await expect(
    page.getByRole("link", { name: "Open the prototype" }),
  ).toHaveAttribute("href", selected);

  // A folder with no entry page is not taken, and the form says why.
  const folder = page.getByLabel("Folder of the site");
  const publish = page.getByRole("button", { name: "Publish" });
  await folder.setInputFiles(
    folderOf(testInfo.outputPath("drafts"), { "notes.html": "<p>Notes</p>" }),
  );
  await publish.click();
  await expect(page.getByRole("alert")).toHaveText(
    "The folder has no index.html file at its root.",
  );
  await capture(page, "prototype-publish-refused");

  const index = "<!doctype html><h1>Landing</h1>";
  const style = "h1 { color: teal; }\n".repeat(100);
  const hero = `<svg>${" ".repeat(1_500_000)}</svg>`;
  // The oldest has three files and the newest one: neither row has its
  // number as its count.
  const sites = [
    { "index.html": index, "style.css": style, "hero.svg": hero },
    { "index.html": index, "style.css": style },
    { "index.html": index },
  ];
  for (const [published, site] of sites.entries()) {
    await folder.setInputFiles(folderOf(testInfo.outputPath("site"), site));
    await publish.click();
    await expect(page.getByRole("row")).toHaveCount(published + 2);
  }
  await expect(folder).toBeEnabled();
  await capture(page, "prototype-published");

  // With no script, the section says what publishing takes, and shows
  // nothing to press.
  const plain = await page
    .context()
    .browser()
    ?.newContext({
      ...project.use,
      storageState: await page.context().storageState(),
      javaScriptEnabled: false,
    });
  if (plain === undefined) throw new Error("no browser");
  const read = await plain.newPage();
  await read.goto(page.url());
  await expect(read.getByText(/takes a browser that runs/)).toBeVisible();
  await expect(read.getByLabel("Folder of the site")).toBeHidden();
  await expect(read.getByRole("button", { name: "Publish" })).toBeHidden();
  await capture(read, "prototype-no-script");
  await plain.close();

  // A publication that the storage keeps waiting shows where it is, and
  // can be cancelled.
  const waiting = Promise.withResolvers<void>();
  await page.route(UPLOAD, async (route) => {
    await waiting.promise;
    await route.abort();
  });
  await folder.setInputFiles(
    folderOf(testInfo.outputPath("site"), {
      "index.html": `${index}<p>Soon</p>`,
    }),
  );
  await publish.click();
  await expect(page.getByRole("status")).toHaveText("Sending the files…");
  await expect(page.getByRole("progressbar")).toBeVisible();
  await capture(page, "prototype-publishing");
  await page.getByRole("button", { name: "Cancel" }).click();
  waiting.resolve();
  await expect(page.getByRole("alert")).toHaveText(
    "Publication cancelled: no version was published.",
  );
  await capture(page, "prototype-publish-cancelled");
  await page.unroute(UPLOAD);
  // With nothing held any more, the same folder goes through, once the
  // application, asked first while it removes a file the folder needs,
  // is asked again: the second time waits until the capture.
  let asked = 0;
  const second = Promise.withResolvers<void>();
  await page.route(PREPARE, async (route) => {
    asked += 1;
    if (asked === 1) {
      await route.fulfill({
        status: 503,
        contentType: "application/problem+json",
        body: JSON.stringify({ status: 503, code: "removal-under-way" }),
      });
      return;
    }
    await second.promise;
    await route.fallback();
  });
  await publish.click();
  await expect(page.getByRole("status")).toHaveText(
    "The application is removing files that this version needs. Waiting to ask it again…",
  );
  await expect.poll(() => asked).toBe(2);
  await capture(page, "prototype-publish-waiting");
  second.resolve();

  const rows = page.getByRole("row");
  // A row of headers, then the newest version first.
  await expect(rows).toHaveCount(5);
  await expect(rows.nth(1).getByRole("rowheader")).toHaveText("4");
  await expect(rows.nth(1)).toContainText("42 bytes");
  await expect(rows.nth(4).getByRole("rowheader")).toHaveText("1");
  await expect(rows.nth(4)).toContainText("1.5 MB");

  // The owner's own address is none to share with.
  const field = page.getByLabel("E-mail address");
  await field.fill("owner@example.com");
  await page.getByRole("button", { name: "Give access" }).click();
  await expect(page.getByRole("region")).toBeFocused();
  await expect(field).toHaveValue("owner@example.com");
  await capture(page, "prototype-share-refused");

  for (const email of ["reviewer@example.com", "a.long.address@example.org"]) {
    await field.fill(email);
    await page.getByRole("button", { name: "Give access" }).click();
    await expect(
      page.getByRole("button", { name: `Remove ${email} from Landing page` }),
    ).toBeVisible();
  }
  await capture(page, "prototype");

  await page
    .getByRole("button", {
      name: "Remove reviewer@example.com from Landing page",
    })
    .click();
  await expect(page.getByText("reviewer@example.com")).toHaveCount(0);

  // A second view of what was stored: the access of the space, whose
  // share leads back here.
  await page.getByRole("link", { name: "Manage access" }).click();
  await expect(page.getByText("a.long.address@example.org")).toBeVisible();
  await expect(page.getByText("reviewer@example.com")).toHaveCount(0);
  await capture(page, "space-access-shares");
  await page.getByRole("link", { name: "Landing page" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Landing page",
  );
});
