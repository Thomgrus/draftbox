import { expect, type Page, test } from "@playwright/test";
import { takePictures } from "../../../../dev/pictures.ts";
import { prove } from "../../../../e2e/identity.ts";
import { folderOf, unfold } from "../../../../e2e/publishing.ts";
import { capture, OWNER, signInAs } from "../drive.ts";
import { PORT } from "../playwright.config.ts";
import { SITES } from "../sites.ts";

// Publishes a site from the page of a prototype.
async function publish(page: Page, site: keyof typeof SITES) {
  await page.getByLabel("Folder of the site").setInputFiles(
    folderOf(test.info().outputPath("site"), {
      "index.html": SITES[site],
    }),
  );
  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByRole("region")).toBeFocused();
}

async function createSpace(page: Page, name: string) {
  await page.goto("/spaces/new");
  await page.getByLabel("Name").fill(name);
  await page.getByRole("button", { name: "Create the space" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
  return page.url();
}

// Whether the pictures that show on the page came: those further down come
// once they are scrolled to.
async function expectPictures(page: Page, count: number) {
  const pictures = page.locator("main img");
  await expect(pictures).toHaveCount(count);
  for (const picture of await pictures.all()) {
    await picture.scrollIntoViewIfNeeded();
    await expect(picture).toHaveJSProperty("naturalWidth", 640);
  }
  await page.evaluate(() => scrollTo(0, 0));
}

test("the prototypes and the spaces are rows until one of them has a picture, then cards, and a guest finds the pictures of what they may open", async ({
  page,
  browser,
}, { project }) => {
  test.setTimeout(240_000);
  await signInAs(page, OWNER);
  const name = `Library on a ${project.name}`;
  const library = await createSpace(page, name);
  const add = async (space: string, label: string) => {
    await page.goto(space);
    await page.getByRole("link", { name: "Add a prototype" }).click();
    await page.getByLabel("Name").fill(label);
    await page.getByRole("button", { name: "Add the prototype" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(label);
  };
  const LONG =
    "Registration for the members of the library and of its four branches";
  for (const [label, site] of [
    [LONG, "card"],
    ["Draft", "white"],
    ["Night", "black"],
    ["Children", "children"],
    ["Welcome", "welcome"],
  ] as const) {
    await add(library, label);
    await publish(page, site);
  }
  await add(library, "Newsletter");
  await page.goto(library);
  await expect(page.locator("main img")).toHaveCount(0);
  await capture(page, "pictures-none-space");
  await page.goto("/");
  await capture(page, "pictures-none-spaces");

  const pair = await createSpace(page, `Pair on a ${project.name}`);
  await add(pair, "Left");
  await publish(page, "children");
  await add(pair, "Right");
  await publish(page, "card");
  const single = await createSpace(page, `Single on a ${project.name}`);
  await add(single, "Alone");
  await publish(page, "white");
  await createSpace(page, `Nothing yet on a ${project.name}`);

  await takePictures(PORT);

  await page.goto(library);
  // The last published first, and what never was after all of them.
  await expect(page.getByRole("listitem")).toContainText([
    "Welcome",
    "Children",
    "Night",
    "Draft",
    LONG,
    "Newsletter",
  ]);
  await expectPictures(page, 5);
  await capture(page, "pictures-space");
  await page.emulateMedia({ colorScheme: "dark" });
  await capture(page, "pictures-space-dark");
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto(single);
  await expectPictures(page, 1);
  await capture(page, "pictures-alone");

  // A version that is newer than the picture: the card shows none, and the
  // spaces show the pictures of the three others that came last.
  await page.goto(library);
  const card = page.getByRole("listitem").filter({ hasText: "Children" });
  await card.click({ position: { x: 10, y: 10 } });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Children");
  await unfold(page);
  await publish(page, "card");
  const behind = page.url();
  await page.goto(library);
  await expect(page.getByRole("listitem").first()).toContainText("Version 2");
  await expectPictures(page, 4);
  await expect(card.locator("img")).toHaveCount(0);
  await capture(page, "pictures-behind");
  await page.goto("/");
  await expectPictures(page, 6);
  await capture(page, "pictures-spaces");

  // Someone let into two prototypes of the space, one with no picture.
  for (const shared of [behind, library]) {
    await page.goto(shared);
    if (shared === library) {
      await page.getByRole("link", { name: "Welcome" }).click();
    }
    await page.getByLabel("E-mail address").fill("reader@example.com");
    await page.getByRole("button", { name: "Give access" }).click();
    await expect(page.getByRole("region")).toBeFocused();
  }
  const guests = await browser.newContext({ ...project.use, locale: "fr-FR" });
  const guest = await guests.newPage();
  await guest.goto("/sign-in");
  await prove(guest, "reader@example.com");
  const shown = guest.getByRole("listitem").filter({ hasText: name });
  await expect(shown).toContainText("2 prototypes");
  await expect(shown.locator("img")).toHaveCount(1);
  await capture(guest, "pictures-guest-spaces");
  await shown.click();
  await expect(guest.getByRole("listitem")).toContainText([
    "Children",
    "Welcome",
  ]);
  await expect(guest.locator("main img")).toHaveCount(1);
  await capture(guest, "pictures-guest-space");
  await guests.close();

  for (const space of [library, pair, single]) {
    await page.goto(`${space}/deletion`);
    await page.getByRole("button", { name: "Delete the space" }).click();
  }
});
