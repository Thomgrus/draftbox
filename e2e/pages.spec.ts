import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { takePictures } from "../dev/pictures.ts";
import { APP, PORT } from "../playwright.config.ts";
import { prove } from "./identity.ts";
import {
  fileOf,
  folderOf,
  onPrototypePage,
  publishVersion,
  unfold,
} from "./publishing.ts";

// Where the pages of the application complained in the console, of a file
// one could not load or of a rule of its own it broke: nowhere, on a page
// that is as meant. Not what the identity provider's pages complain of.
function complaints(page: Page) {
  const heard: string[] = [];
  page.on("console", (message) => {
    const { url } = message.location();
    if (message.type() === "error" && url.startsWith(APP)) heard.push(url);
  });
  page.on("pageerror", () => heard.push(page.url()));
  return heard;
}

// What axe asks of a target when it is told to: as much room as a finger
// takes, more than what WCAG asks at level AA, be it by its own size or by
// what is left around it. A link in a sentence is as tall as its line.
const ROOMY = {
  enabled: true,
  checks: {
    "target-size": { options: { minSize: 44 } },
    "target-offset": { options: { minOffset: 44 } },
  },
};

// Has axe look for what keeps someone from using the page, and for targets
// that are hard to press. The page is no wider than its screen either.
async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .options({ rules: { "target-size": ROOMY } })
    .analyze();
  expect(violations).toEqual([]);
  const beside = await page
    .locator("html")
    .evaluate((html) => html.scrollWidth - html.clientWidth);
  expect(beside).toBe(0);
}

// What leads to the pages that create a space and that add a prototype.
const CREATE = /^(Create a space|Créer un espace)$/;
const ADD = /^(Add a prototype|Ajouter un prototype)$/;

// Creates a space from the page of the spaces, which leads to its page.
async function createSpace(page: Page, name: string) {
  await page.getByRole("link", { name: CREATE }).click();
  await page.getByRole("textbox").fill(name);
  await page.getByRole("textbox").press("Enter");
  await expect(page).toHaveURL(/\/spaces\/[a-z0-9]{12}$/);
}

// Adds a prototype from the page of a space, which leads to its page.
async function addPrototype(page: Page, label: string) {
  await page.getByRole("link", { name: ADD }).click();
  await page.getByRole("textbox").fill(label);
  await page.getByRole("textbox").press("Enter");
  await expect(page).toHaveURL(/\/prototypes\/[a-z0-9]{12}$/);
}

// Has the keyboard on the one link of a row or of a card, and expects that to
// show at its corner, where a ring around the name alone would not be.
async function expectFocusAround(page: Page, item: Locator) {
  // Away from the edges of the screen, where it would be cut.
  await item.evaluate((one) => one.scrollIntoView({ block: "center" }));
  const around = await item.boundingBox();
  if (around === null) throw new Error("what is listed is not shown");
  const { x, y, width } = around;
  const corner = {
    clip: { x: x + width - 8, y: y - 8, width: 16, height: 16 },
  };
  await page.mouse.move(0, 0);
  const before = await page.screenshot(corner);
  await item.getByRole("link").focus();
  expect((await page.screenshot(corner)).equals(before)).toBe(false);
  await item.getByRole("link").blur();
}

// The narrowest screen a page is made for, as WCAG asks. One scheme of
// colours is enough to see it: no colour changes where things go.
const NARROW = { width: 320, height: 640 };
const SCREENS = [
  { colorScheme: "light", screen: "a wide screen", viewport: undefined },
  { colorScheme: "dark", screen: "a narrow screen", viewport: NARROW },
] as const;

for (const { colorScheme, screen, viewport } of SCREENS) {
  for (const locale of ["en-GB", "fr-FR"]) {
    test.describe(`in ${locale}, on a ${colorScheme} system and ${screen}`, () => {
      test.use({ colorScheme, locale, ...(viewport && { viewport }) });

      test("the home page and the page of an address with nothing can be used by everyone", async ({
        page,
      }) => {
        const heard = complaints(page);

        await page.goto("/");
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await expectAccessible(page);
        expect(heard).toEqual([]);
        const missing = await page.goto("/nowhere");
        await expectAccessible(page);

        // Some browsers tell of the page itself, which is not found, and
        // that is all: a file the page could not load would be told of
        // at its own address.
        expect(missing?.status()).toBe(404);
        expect(heard.filter((at) => at !== `${APP}/nowhere`)).toEqual([]);
      });

      test("the page about privacy can be used by everyone, and is one link away", async ({
        page,
      }) => {
        const heard = complaints(page);
        await page.goto("/");

        await page
          .getByRole("link", { name: /^(Privacy|Confidentialité)$/ })
          .click();

        await expect(page).toHaveURL(`${APP}/privacy`);
        await expect(page.getByRole("heading", { level: 1 })).toHaveText(
          /^(Privacy|Confidentialité)$/,
        );
        await expectAccessible(page);
        expect(heard).toEqual([]);
      });

      test("the pages of someone who cannot open a prototype, and of who did not get through signing in, can be used by everyone", async ({
        page,
      }) => {
        const heard = complaints(page);
        const heading = page.getByRole("heading", { level: 1 });
        // No prototype has this id, which is told to nobody.
        const visited = "/visits/p1aaaaaaaaaa";
        await page.goto(visited);
        await expect(heading).toBeVisible();
        await expectAccessible(page);
        await page.goto("/sign-in");
        await prove(page, "someone@example.com");
        await expect(heading).toBeVisible();

        await page.goto(visited);
        await expect(page.getByRole("main")).toContainText(
          "someone@example.com",
        );
        await expectAccessible(page);
        await page.goto("/sign-in/unfinished");
        await expectAccessible(page);

        // Some browsers tell of the page itself, which is not found.
        expect(heard.filter((at) => at !== `${APP}${visited}`)).toEqual([]);
      });

      test("the page of the spaces and the page of a space can be used by everyone, also when they tell of what they did not take", async ({
        page,
      }) => {
        const heard = complaints(page);
        await page.goto("/sign-in");
        await prove(page, "owner@example.com");
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await expectAccessible(page);

        // What the account unfolds lies over the page.
        const account = page.getByLabel(/^(Account|Compte)/);
        await account.click();
        await expect(
          page.getByRole("button", { name: /^(Sign out|Se déconnecter)$/ }),
        ).toBeVisible();
        await expectAccessible(page);
        await account.click();
        await page.getByRole("link", { name: CREATE }).click();
        await expect(page).toHaveURL(`${APP}/spaces/new`);
        await expectAccessible(page);

        // Spaces alone pass what the browser asks of the field, and are
        // no name.
        await page.getByRole("textbox").fill("   ");
        await page.getByRole("textbox").press("Enter");

        await expect(page).toHaveTitle(/^Err(o|eu)r/);
        // What is wrong is where reading starts.
        await expect(page.getByRole("region")).toBeFocused();
        await expect(page.getByRole("textbox")).toHaveAttribute(
          "aria-invalid",
          "true",
        );
        await expectAccessible(page);

        await page.getByRole("textbox").fill("Clients");
        await page.getByRole("textbox").press("Enter");

        await expect(page).toHaveURL(/\/spaces\/[a-z0-9]{12}$/);
        await expect(page.getByRole("heading", { level: 1 })).toHaveText(
          "Clients",
        );
        await expectAccessible(page);

        await page.getByRole("link", { name: ADD }).click();
        await expect(page).toHaveURL(/\/prototypes\/new$/);
        await expectAccessible(page);
        await page.getByRole("textbox").fill("   ");
        await page.getByRole("textbox").press("Enter");

        await expect(page).toHaveTitle(/^Err(o|eu)r/);
        await expect(page.getByRole("region")).toBeFocused();
        await expectAccessible(page);

        // The space with a prototype in it, which has nothing published.
        await page.getByRole("textbox").fill("Hero");
        await page.getByRole("textbox").press("Enter");
        await page.getByRole("link", { name: "Clients", exact: true }).click();
        await expect(
          page.getByText(/^(Nothing published|Rien de publié)$/),
        ).toBeVisible();
        await expectAccessible(page);

        // The page of who was let into the space, which a browser lets
        // send an address the application does not take.
        await page.getByRole("link", { name: /^Acc(ess|ès)$/ }).click();
        await expect(page).toHaveURL(/\/access$/);
        await expectAccessible(page);
        await page.getByRole("textbox").fill("guest@example");
        await page.getByRole("textbox").press("Enter");

        await expect(page).toHaveTitle(/^Err(o|eu)r/);
        await expect(page.getByRole("region")).toBeFocused();
        await expect(page.getByRole("textbox")).toHaveAttribute(
          "aria-invalid",
          "true",
        );
        await expectAccessible(page);

        await page.getByRole("textbox").fill("guest@example.com");
        await page.getByRole("textbox").press("Enter");

        await expect(
          page.getByRole("button", { name: /guest@example\.com/ }),
        ).toBeVisible();
        await expect(page.getByRole("region")).toBeFocused();
        await expectAccessible(page);

        // A form that is refused is told of at the address it was sent to,
        // for the status of its answer, and nothing else is.
        const refused = /\/(new|access)$/;
        expect(heard.filter((at) => !refused.test(at))).toEqual([]);
      });

      test("the page of a prototype and the pages that ask before making it public and before deleting it can be used by everyone, before and after a version is published from it", async ({
        page,
      }, testInfo) => {
        // axe looks at it many times over.
        test.slow();
        const heard = complaints(page);
        await page.goto("/sign-in");
        await prove(page, "owner@example.com");
        await createSpace(page, "Clients");
        await addPrototype(page, "Hero");

        await expect(page).toHaveURL(/\/prototypes\/[a-z0-9]{12}$/);
        await expect(page.getByRole("heading", { level: 1 })).toHaveText(
          "Hero",
        );
        await expectAccessible(page);

        await page
          .getByLabel(/^(Folder of the site|Dossier du site)$/)
          .setInputFiles(
            folderOf(testInfo.outputPath("site"), {
              "index.html": "<!doctype html><h1>Hero</h1>",
            }),
          );
        await page.getByRole("button", { name: /^(Publish|Publier)$/ }).click();
        await expect(page.getByRole("region")).toHaveText(
          /^(Version 1 is online\.|La version 1 est en ligne\.)$/,
        );
        await expect(page.getByRole("region")).toBeFocused();
        await expectAccessible(page);
        await unfold(page);
        await expectAccessible(page);

        // Public, then private again, each time through the page that asks.
        const prototype = page.url().replace(/#.*$/, "");
        const space = prototype.replace(/\/prototypes\/.*$/, "");
        const answer = async (button: RegExp) => {
          await page.goto(`${prototype}/public`);
          await expectAccessible(page);
          await page.getByRole("button", { name: button }).click();
          await expect(page).toHaveURL(`${prototype}#open-to`);
          await expectAccessible(page);
        };
        await answer(/^(Make public|Rendre public)$/);
        // Public is said wherever it is listed.
        for (const at of [APP, space, `${space}/access`]) {
          await page.goto(at);
          await expectAccessible(page);
        }
        await answer(/^(Back to private|Repasser en privé)$/);

        await page
          .getByRole("link", {
            name: /^(Delete the prototype|Supprimer le prototype)$/,
          })
          .click();

        await expect(page).toHaveURL(/\/prototypes\/[a-z0-9]{12}\/deletion$/);
        await expect(page.getByRole("heading", { level: 1 })).toHaveText(
          /^(Delete Hero\?|Supprimer Hero \?)$/,
        );
        await expectAccessible(page);

        await page
          .getByRole("button", {
            name: /^(Delete the prototype|Supprimer le prototype)$/,
          })
          .click();

        await expect(page).toHaveURL(/\/spaces\/[a-z0-9]{12}$/);
        await expect(
          page.getByRole("link", { name: "Hero", exact: true }),
        ).toHaveCount(0);

        // Deleting the space keeps the owner below the most spaces one may
        // own, over a whole run.
        await page.getByRole("link", { name: /^(Settings|Réglages)$/ }).click();
        await page
          .getByRole("link", {
            name: /^(Delete the space|Supprimer l’espace)$/,
          })
          .click();
        await page
          .getByRole("button", {
            name: /^(Delete the space|Supprimer l’espace)$/,
          })
          .click();

        await expect(page).toHaveURL(`${APP}/`);
        expect(heard).toEqual([]);
      });

      test("the form that publishes a version can be used by everyone when it tells why a folder is not taken, and while a publication is under way, until it is cancelled", async ({
        page,
      }, testInfo) => {
        const { discard } = await onPrototypePage(page, "Drafts");
        const folder = page.getByLabel(
          /^(Folder of the site|Dossier du site)$/,
        );
        const publish = page.getByRole("button", {
          name: /^(Publish|Publier)$/,
        });

        await folder.setInputFiles(
          folderOf(testInfo.outputPath("no-entry"), { "page.html": "" }),
        );
        await publish.click();

        await expect(page.getByRole("alert")).toHaveText(
          /^(The folder has no index\.html file at its root\.|Le dossier n’a pas de fichier index\.html à sa racine\.)$/,
        );
        await expect(folder).toHaveAttribute("aria-invalid", "true");
        await expect(publish).toBeFocused();
        await expectAccessible(page);

        // The storage takes no content until the test lets it, and then
        // none.
        const held = Promise.withResolvers<void>();
        await page.route(
          /\/draftbox\/[a-z0-9]{12}\/[0-9a-f]{64}\?/,
          async (route) => {
            await held.promise;
            await route.abort();
          },
        );
        await folder.setInputFiles(
          folderOf(testInfo.outputPath("site"), {
            "index.html": "<!doctype html><h1>Hero</h1>",
          }),
        );
        await publish.click();

        const cancel = page.getByRole("button", {
          name: /^(Cancel|Annuler)$/,
        });
        await expect(cancel).toBeFocused();
        const status = page.locator("#publish").getByRole("status");
        await expect(status).toHaveText(
          /^(Sending the files…|Envoi des fichiers…)$/,
        );
        await expect(
          page.getByRole("progressbar", {
            name: /^(Progress of the publication|Avancement de la publication)$/,
          }),
        ).toBeVisible();
        await expect(folder).toBeDisabled();
        await expect(publish).toBeHidden();
        await expect(page.getByRole("alert")).toHaveText("");
        await expectAccessible(page);

        await cancel.click();
        held.resolve();

        // Told as what someone chose, not as a problem.
        await expect(page.getByRole("alert")).toHaveText("");
        await expect(status).toHaveText(
          /^(Publication cancelled: no version was published\.|Publication annulée : aucune version n’a été publiée\.)$/,
        );
        await expect(publish).toBeFocused();
        await expect(folder).toBeEnabled();
        await page.reload();
        await expect(page.locator("#versions")).toHaveCount(0);
        await expect(folder).toBeVisible();

        await discard();
      });

      test("the sharing of a prototype alone can be used by everyone, also when it tells of an address it did not take", async ({
        page,
      }) => {
        const heard = complaints(page);
        await page.goto("/sign-in");
        await prove(page, "owner@example.com");
        await createSpace(page, "Clients");
        await addPrototype(page, "Hero");
        await expect(page).toHaveURL(/\/prototypes\/[a-z0-9]{12}$/);
        const prototype = page.url();

        // The owner's own address is none to share with.
        await page.getByRole("textbox").fill("owner@example.com");
        await page.getByRole("textbox").press("Enter");

        await expect(page).toHaveTitle(/^Err(o|eu)r/);
        await expect(page.getByRole("region")).toBeFocused();
        await expect(page.getByRole("textbox")).toHaveAttribute(
          "aria-invalid",
          "true",
        );
        await expectAccessible(page);

        await page.getByRole("textbox").fill("guest@example.com");
        await page.getByRole("textbox").press("Enter");

        await expect(page).toHaveURL(`${prototype}#just-done`);
        const guest = page.getByRole("button", { name: /guest@example\.com/ });
        await expect(guest).toBeVisible();
        const told = page.getByRole("region");
        await expect(told).toBeFocused();
        // Also once the script has shown the form above it.
        await expect(
          page.getByLabel(/^(Folder of the site|Dossier du site)$/),
        ).toBeVisible();
        await expect(told).toBeInViewport({ ratio: 1 });
        await expectAccessible(page);

        await guest.click();

        await expect(guest).toHaveCount(0);
        await expect(told).toBeFocused();
        await expect(told).toHaveText(
          /^guest@example\.com (can no longer open this prototype\.|ne peut plus ouvrir ce prototype\.)$/,
        );
        await expectAccessible(page);
        // Told once.
        await page.reload();
        await expect(told).toHaveCount(0);

        // Deleting the space keeps the owner below the most spaces one may
        // own, over a whole run.
        await page.getByRole("link", { name: "Clients", exact: true }).click();
        await page.getByRole("link", { name: /^(Settings|Réglages)$/ }).click();
        await page
          .getByRole("link", {
            name: /^(Delete the space|Supprimer l’espace)$/,
          })
          .click();
        await page
          .getByRole("button", {
            name: /^(Delete the space|Supprimer l’espace)$/,
          })
          .click();

        await expect(page).toHaveURL(`${APP}/`);
        // The refused address alone is told of.
        expect(heard.filter((at) => at !== `${prototype}/access`)).toEqual([]);
      });

      test("the settings of a space and the page that asks before deleting it can be used by everyone, also when they tell of what they did not take", async ({
        page,
      }) => {
        const heard = complaints(page);
        await page.goto("/sign-in");
        await prove(page, "owner@example.com");
        await createSpace(page, "Clients");

        // The settings of the space, where it gets another name.
        await page.getByRole("link", { name: /^(Settings|Réglages)$/ }).click();
        await expect(page).toHaveURL(/\/settings$/);
        await expect(page.getByRole("textbox")).toHaveValue("Clients");
        await expectAccessible(page);
        await page.getByRole("textbox").fill("   ");
        await page.getByRole("textbox").press("Enter");

        await expect(page).toHaveTitle(/^Err(o|eu)r/);
        await expect(page.getByRole("region")).toBeFocused();
        await expectAccessible(page);

        await page.getByRole("textbox").fill("Customers");
        await page.getByRole("textbox").press("Enter");

        await expect(page.getByRole("heading", { level: 1 })).toHaveText(
          "Customers",
        );
        await expectAccessible(page);

        // The page that asks before the space is deleted. Deleting it keeps
        // the owner below the most spaces one may own, over a whole run.
        await page
          .getByRole("link", {
            name: /^(Delete the space|Supprimer l’espace)$/,
          })
          .click();

        await expect(page).toHaveURL(/\/spaces\/[a-z0-9]{12}\/deletion$/);
        await expect(page.getByRole("heading", { level: 1 })).toHaveText(
          /^(Delete the space Customers\?|Supprimer l’espace Customers \?)$/,
        );
        await expectAccessible(page);
        // Other spaces may bear the same name: this one is told by its
        // address.
        const deleted = new URL(page.url()).pathname.replace(/\/deletion$/, "");

        await page
          .getByRole("button", {
            name: /^(Delete the space|Supprimer l’espace)$/,
          })
          .click();

        await expect(page).toHaveURL(`${APP}/`);
        await expect(page.locator(`a[href="${deleted}"]`)).toHaveCount(0);
        await expectAccessible(page);
        // The refused name alone is told of.
        expect(
          heard.filter((at) => !/\/spaces\/[a-z0-9]{12}\/settings$/.test(at)),
        ).toEqual([]);
      });
    });
  }
}

// While it waits, the form shows what it shows while it sends, which the
// walks above check in both schemes of colours: one is enough here.
for (const locale of ["en-GB", "fr-FR"]) {
  test.describe(`in ${locale}`, () => {
    test.use({ locale, colorScheme: "light" });

    test("the form that publishes a version can be used by everyone while the application is removing files the version needs, until it is no longer waited for", async ({
      page,
    }, testInfo) => {
      // On a clock that the test pauses, then moves.
      await page.clock.install();
      const { discard } = await onPrototypePage(page, "Drafts");
      const folder = page.getByLabel(/^(Folder of the site|Dossier du site)$/);
      const publish = page.getByRole("button", {
        name: /^(Publish|Publier)$/,
      });
      // The application answers each time it is asked which files are
      // missing that it is removing one of them, as it says it, but for
      // the second time, which waits until the test lets it.
      let asked = 0;
      const second = Promise.withResolvers<void>();
      await page.route(/\/versions\/prepare$/, async (route) => {
        asked += 1;
        if (asked === 2) await second.promise;
        await route.fulfill({
          status: 503,
          contentType: "application/problem+json",
          body: JSON.stringify({ status: 503, code: "removal-under-way" }),
        });
      });
      await folder.setInputFiles(
        folderOf(testInfo.outputPath("site"), {
          "index.html": "<!doctype html><h1>Hero</h1>",
        }),
      );
      await publish.click();

      await expect(page.locator("#publish").getByRole("status")).toHaveText(
        /^(The application is removing files that this version needs\. Waiting to ask it again…|L’application supprime des fichiers dont cette version a besoin\. En attente avant de lui redemander…)$/,
      );
      await expect(
        page.getByRole("button", { name: /^(Cancel|Annuler)$/ }),
      ).toBeFocused();
      await expect(page.getByRole("progressbar")).not.toHaveAttribute("value");
      await expect.poll(() => asked).toBe(2);
      await expectAccessible(page);

      // Paused once axe, which needs it to run, is done: a wait is then
      // over when the clock is moved past it.
      await page.clock.pauseAt(Date.now() + 60_000);
      second.resolve();
      await expect
        .poll(async () => {
          await page.clock.runFor(8000);
          return page.getByRole("alert").textContent();
        })
        .toMatch(
          /^(The application is still removing files that this version needs, and the version is not published\. Try again later\.|L’application est encore en train de supprimer des fichiers dont cette version a besoin, et la version n’est pas publiée\. Réessayez plus tard\.)$/,
        );
      expect(asked).toBe(5);
      await expect(publish).toBeFocused();
      await expect(folder).not.toHaveAttribute("aria-invalid");

      await discard();
    });
  });
}

test.describe("someone whose browser prefers French", () => {
  test.use({ locale: "fr-FR", colorScheme: "light" });

  test("reads the pages in French, and in English once they choose it", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("lang", "fr");
    await expect(
      page.getByRole("link", { name: "Se connecter" }),
    ).toBeVisible();

    await page.getByRole("button", { name: "English" }).click();

    await expect(page).toHaveURL(`${APP}/`);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
  });

  test("gets the dark look when they choose it, whatever their system asks for, then the look of their system again", async ({
    page,
  }) => {
    // The colours the styles give the page under each look.
    const LIGHT = "rgb(255, 255, 255)";
    const DARK = "rgb(23, 22, 28)";
    const body = page.locator("body");
    await page.goto("/nowhere");
    await expect(body).toHaveCSS("background-color", LIGHT);

    await page.getByRole("button", { name: "Sombre" }).click();

    await expect(page).toHaveURL(`${APP}/nowhere`);
    await expect(page.getByRole("button", { name: "Sombre" })).toHaveAttribute(
      "aria-current",
      "true",
    );
    await expect(body).toHaveCSS("background-color", DARK);
    await expectAccessible(page);

    await page.getByRole("button", { name: "Système" }).click();

    await expect(body).toHaveCSS("background-color", LIGHT);
  });
});

test("someone signs in from the home page, creates a space, adds a prototype to it, finds both listed, and signs out", async ({
  page,
  browserName,
}) => {
  const heard = complaints(page);
  const name = `Pitch for ${browserName}`;
  await page.goto("/");

  await page.getByRole("link", { name: "Sign in" }).click();
  await prove(page, "owner@example.com");

  await expect(page).toHaveURL(`${APP}/`);
  await expect(page.getByRole("heading", { name: "My spaces" })).toBeVisible();
  await expect(page.getByRole("link", { name })).toHaveCount(0);

  await page.getByRole("link", { name: "Create a space" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill(name);
  await page.getByRole("button", { name: "Create the space" }).click();

  await expect(page).toHaveURL(/\/spaces\/[a-z0-9]{12}$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
  await expect(
    page.getByText("This space has no prototype yet."),
  ).toBeVisible();

  await page.getByRole("link", { name: "Add a prototype" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill("Hero");
  await page.getByRole("button", { name: "Add the prototype" }).click();

  // Its own page, where it is published.
  await expect(page).toHaveURL(/\/prototypes\/[a-z0-9]{12}$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Hero");
  const prototype = new URL(page.url()).pathname;

  await page.getByRole("link", { name: "Spaces", exact: true }).click();

  await expect(page).toHaveURL(`${APP}/`);
  await expect(
    page.getByRole("listitem").filter({ hasText: name }),
  ).toContainText("1 prototype, nothing published");
  await page.getByRole("link", { name }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
  await expect(
    page.getByRole("link", { name: "Hero", exact: true }),
  ).toHaveAttribute("href", prototype);

  await page.getByLabel("Account: owner@example.com").click();
  await page.getByRole("button", { name: "Sign out" }).click();

  await expect(page).toHaveURL(`${APP}/`);
  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
  expect(heard).toEqual([]);
});

test("whatever can be pressed shows it under the pointer", async ({ page }) => {
  const { discard } = await onPrototypePage(page, "Drafts");
  const prototype = page.url();

  // Between them, every kind of link and button there is, the bar and the
  // foot being the same on all.
  for (const { path, within } of [
    { path: prototype, within: "body" },
    { path: `${prototype}/deletion`, within: "main" },
    { path: prototype.replace(/\/prototypes\/.*$/, ""), within: "main" },
    { path: "/", within: "main li:first-child" },
  ]) {
    await page.goto(path);
    await page.getByLabel(/^Account/).click();
    for (const target of await page
      .locator(within)
      .locator("a:not(.skip), button, summary, input[type=file]")
      .filter({ visible: true })
      .all()) {
      await page.mouse.move(0, 0);
      const before = await target.screenshot();
      // Near its start, where a field for files has its button.
      await target.hover({ position: { x: 10, y: 10 } });
      const after = await target.screenshot();
      expect(
        after.equals(before),
        `${await target.evaluate((shown) => shown.outerHTML)} on ${path}`,
      ).toBe(false);
    }
  }

  await discard();
});

// What is filled with the one colour that says what a page is most come to
// for.
const BRAND = "rgb(75, 63, 214)";
const filled = (page: Page) =>
  page
    .locator("a, button, summary")
    .filter({ visible: true })
    .evaluateAll(
      (shown, brand) =>
        shown
          .filter((one) => {
            const { defaultView } = one.ownerDocument;
            return defaultView?.getComputedStyle(one).backgroundColor === brand;
          })
          .map((one) => one.textContent),
      BRAND,
    );

test("the page of a prototype has one thing it is most come to for, and its address is copied by a button, which says so", async ({
  page,
}, testInfo) => {
  const { site, discard } = await onPrototypePage(page, "Copied");
  const email = page.getByLabel("E-mail address");
  expect(await filled(page)).toEqual(["Publish"]);
  await expect(page.getByRole("link", { name: "Open Hero" })).toHaveCount(0);

  await page
    .getByLabel("Folder of the site")
    .setInputFiles(folderOf(testInfo.outputPath("site"), { "index.html": "" }));
  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByRole("region")).toBeFocused();
  expect(await filled(page)).toEqual(["Publish a version"]);
  await unfold(page);
  expect(await filled(page)).toEqual(["Publish"]);
  await expect(page.getByRole("link", { name: "Open Hero" })).toHaveAttribute(
    "href",
    `${site}/`,
  );

  // At hand where someone was just given access.
  await email.fill("guest@example.com");
  await email.press("Enter");
  const told = page.getByRole("region");
  await expect(told).toContainText("send them this address");
  await told.getByRole("button", { name: "Copy the address" }).click();
  await expect(told.getByRole("status")).toHaveText("Address copied.");
  await email.focus();
  await email.press("ControlOrMeta+V");
  await expect(email).toHaveValue(`${site}/`);

  await discard();
});

test.describe("in a browser that runs no script", () => {
  // So narrow and low that the page has to go to what it says.
  test.use({ javaScriptEnabled: false, viewport: NARROW });

  test("the page of a prototype says who was just let in, once, and shows no button that does nothing", async ({
    page,
  }) => {
    const { site, discard } = await onPrototypePage(page, "Plain");
    const email = page.getByLabel("E-mail address");

    await email.fill("guest@example.com");
    await email.press("Enter");

    const told = page.getByRole("region");
    await expect(told).toBeFocused();
    await expect(told).toBeInViewport({ ratio: 1 });
    await expect(told).toContainText("guest@example.com can open");
    await expect(told.locator("code")).toHaveText(`${site}/`);
    await expect(
      page.getByRole("button", { name: /Copy|^Publish/ }),
    ).toHaveCount(0);
    expect(page.url()).not.toContain("guest");
    await page.reload();
    await expect(told).toHaveCount(0);
    await expect(page.getByText("guest@example.com")).toBeVisible();

    await discard();
  });
});

test("a space opens from anywhere on its row, and the bar stays on one line on a phone", async ({
  page,
}) => {
  const { discard } = await onPrototypePage(page, "Opened from its row");
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/");

  const bar = await page.getByRole("banner").boundingBox();
  // Less than two targets, one over the other.
  expect(bar?.height).toBeLessThan(2 * 44);
  const row = page
    .getByRole("listitem")
    .filter({ hasText: "Opened from its row" });
  await expectFocusAround(page, row);
  const around = await row.boundingBox();
  if (around === null) throw new Error("the row is not shown");
  // Its corner, which neither its name nor what it holds reaches.
  const corner = { x: around.width - 10, y: 10 };
  for (const part of [
    row.getByRole("link"),
    row.getByText("1 prototype, nothing published"),
  ]) {
    const box = await part.boundingBox();
    if (box === null) throw new Error("a part of the row is not shown");
    const x = around.x + corner.x - box.x;
    const y = around.y + corner.y - box.y;
    expect(x >= 0 && x <= box.width && y >= 0 && y <= box.height).toBe(false);
  }
  await row.click({ position: corner });

  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Opened from its row",
  );
  await discard();
});

test("a list with a picture is made of cards, which everyone can use and which open from anywhere, and a picture that does not come leaves the card of what has none", async ({
  page,
  context,
  browserName,
}) => {
  // axe looks at it many times over.
  test.slow();
  const name = `Pictured in ${browserName}`;
  const { discard } = await onPrototypePage(page, name);
  const id = page.url().split("/").at(-1);
  if (id === undefined) throw new Error("the page is of no prototype");
  const site = [fileOf("index.html", "<body style='background: teal'>")];
  await publishVersion(context, APP, { id }, site);
  await takePictures(PORT);
  const card = page
    .getByRole("listitem")
    .filter({ hasText: new RegExp(`^(${name}|Hero)`) });
  const frame = card.locator(".picture");
  const picture = card.locator("img");
  const space = page.url().replace(/\/prototypes\/.*$/, "");

  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const at of [APP, space]) {
    await page.goto(at);
    await expect(picture).toHaveJSProperty("naturalWidth", 640);
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await expectAccessible(page);
    }
    const wide = page.viewportSize();
    await page.setViewportSize(NARROW);
    await expectAccessible(page);
    if (wide !== null) await page.setViewportSize(wide);
  }

  await expectFocusAround(page, card);

  // It moves for those alone who did not ask for less of that.
  await card.hover();
  await expect(frame).toHaveCSS("translate", "none");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(frame).toHaveCSS("translate", "0px -2px");
  await page.emulateMedia({ reducedMotion: "reduce" });

  // Refused, as to who was just removed, or lost on the way.
  const shown = await frame.screenshot();
  await picture.evaluate((one) => one.remove());
  const plain = await frame.screenshot();
  expect(shown.equals(plain)).toBe(false);
  for (const status of [404, undefined]) {
    await page.route("**/preview", (route) =>
      status === undefined ? route.abort() : route.fulfill({ status }),
    );
    await page.reload();
    await card.hover();
    await expect(picture).toHaveJSProperty("complete", true);
    expect((await frame.screenshot()).equals(plain), String(status)).toBe(true);
    await page.unroute("**/preview");
  }

  // Its corner, far from its name.
  await card.click({ position: { x: 10, y: 10 } });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Hero");
  await discard();
});

test("someone who may not create spaces is offered no way to, and is told under which address nothing is shared with them", async ({
  page,
}) => {
  await page.goto("/sign-in");
  await prove(page, "nobody@example.com");

  await expect(
    page.getByText("Nothing is shared with nobody@example.com."),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Create a space" })).toHaveCount(
    0,
  );
});

// Ends the session of whoever is signed in, here and at the identity
// provider, while the page they are on stays open.
const endSession = (page: Page) => page.context().clearCookies();

test("someone whose session is over when they create a space signs in again, comes back to the form, and finds no space created", async ({
  page,
}) => {
  const heard = complaints(page);
  await page.goto("/sign-in");
  await prove(page, "owner@example.com");
  await page.getByRole("link", { name: "Create a space" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill("Never created");
  await endSession(page);

  await page.getByRole("button", { name: "Create the space" }).click();
  await prove(page, "owner@example.com");

  await expect(page).toHaveURL(`${APP}/spaces/new`);
  await expect(page.getByRole("textbox", { name: "Name" })).toHaveValue("");
  await page.getByRole("link", { name: "All spaces" }).click();
  await expect(page.getByRole("link", { name: "Never created" })).toHaveCount(
    0,
  );
  expect(heard).toEqual([]);
});

test("someone whose session is over when they delete a prototype signs in again, and is asked again before it is deleted", async ({
  page,
}) => {
  const { complaints, discard } = await onPrototypePage(page, "Drafts");
  await page.getByRole("link", { name: "Delete the prototype" }).click();
  await expect(page).toHaveURL(/\/deletion$/);
  const question = page.url();
  await endSession(page);

  await page.getByRole("button", { name: "Delete the prototype" }).click();
  await prove(page, "owner@example.com");

  // The question is asked of a prototype that is still there.
  await expect(page).toHaveURL(question);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Delete Hero?",
  );
  await page.getByRole("button", { name: "Delete the prototype" }).click();
  await expect(page).toHaveURL(/\/spaces\/[a-z0-9]{12}$/);
  await expect(
    page.getByText("This space has no prototype yet."),
  ).toBeVisible();
  expect(complaints).toEqual([]);

  await discard();
});

test("someone whose session is over when they choose a language signs in again, and comes back to the page in that language", async ({
  page,
}) => {
  const { discard } = await onPrototypePage(page, "Drafts");
  const prototype = page.url();
  await endSession(page);

  await page.getByRole("button", { name: "Français" }).click();
  await prove(page, "owner@example.com");

  await expect(page).toHaveURL(prototype);
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");

  await discard();
});
