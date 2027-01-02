import {
  type Browser,
  type BrowserContext,
  expect,
  type Page,
  test,
} from "@playwright/test";
import { APP, PROTOTYPES } from "../playwright.config.ts";
import { prove } from "./identity.ts";
import { fileOf, publishVersion } from "./publishing.ts";

const OWNER = "owner@example.com";

const PAGE = `<!doctype html>
<link rel="stylesheet" href="style.css">
<h1>Hero</h1>
<a href="pricing/">Pricing</a>`;
const STYLE = "h1 { color: rgb(0, 128, 0); }";
const PRICING = "<!doctype html><h1>Pricing</h1>";

const SITE = [
  fileOf("index.html", PAGE),
  fileOf("style.css", STYLE),
  fileOf("pricing/index.html", PRICING),
];

// Signs someone in at the application, in a browser.
async function signIn(page: Page, email: string) {
  await page.goto("/sign-in");
  await prove(page, email);
  await page.waitForURL(`${APP}/**`);
  const session = await page.request.get("/api/session");
  expect(await session.json()).toEqual({ email });
}

// Asks the API as the page of the application would: with the cookies of
// the browser, and from the origin of the application.
function api(context: BrowserContext) {
  const { request } = context;
  const headers = { origin: APP };
  return {
    request,
    async post(path: string, data: unknown) {
      const response = await request.post(path, { data, headers });
      expect(response.status(), path).toBeLessThan(300);
      return response.json();
    },
    async share(space: { slug: string }, email: string) {
      const path = `/api/spaces/${space.slug}/viewers/${email}`;
      expect((await request.put(path, { headers })).status()).toBe(204);
    },
  };
}

// Creates a space and a prototype in it, and publishes the site as its
// first version. Gives the space, the prototype and its address.
async function publish(context: BrowserContext, name: string) {
  const { post } = api(context);
  const space = await post("/api/spaces", { name });
  const prototype = await post(`/api/spaces/${space.slug}/prototypes`, {
    label: "Hero",
  });
  await publishVersion(context, APP, prototype, SITE);
  return { space, prototype, site: `https://${prototype.id}.${PROTOTYPES}` };
}

// A browser of someone else, who goes to an address and signs in on the
// way.
async function visitor(browser: Browser, url: string, email: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(url);
  await prove(page, email);
  return { page };
}

test("someone signs in with the identity provider, and out", async ({
  page,
}) => {
  await signIn(page, "someone@example.com");

  const out = await page.request.delete("/api/session", {
    headers: { origin: APP },
  });

  expect(out.status()).toBe(204);
  expect((await page.request.get("/api/session")).status()).toBe(401);
});

test("an owner publishes a prototype and shares it; the guest signs in on the way and browses it", async ({
  page,
  browser,
  browserName,
}) => {
  // Each browser shares a space with the same guest: told apart by name.
  const name = `Landing in ${browserName}`;
  await signIn(page, OWNER);
  const { space, site } = await publish(page.context(), name);
  await api(page.context()).share(space, "guest@example.com");

  const visit = await visitor(browser, `${site}/`, "guest@example.com");

  await expect(visit.page).toHaveURL(`${site}/`);
  await expect(visit.page.locator("h1")).toHaveText("Hero");
  await expect(visit.page.locator("h1")).toHaveCSS("color", "rgb(0, 128, 0)");
  await visit.page.getByRole("link", { name: "Pricing" }).click();
  await expect(visit.page).toHaveURL(`${site}/pricing/`);
  await expect(visit.page.locator("h1")).toHaveText("Pricing");

  // At the application, the guest finds the space among those shared
  // with them.
  await visit.page.goto(`${APP}/`);
  await expect(
    visit.page.getByRole("heading", { name: "Shared with me" }),
  ).toBeVisible();
  await expect(
    visit.page.getByRole("listitem").filter({ hasText: name }),
  ).toBeVisible();

  // And in it, the prototype, which leads to its site.
  await visit.page.getByRole("link", { name }).click();
  await visit.page.getByRole("link", { name: "Hero" }).click();
  await expect(visit.page).toHaveURL(`${site}/`);

  // Someone else the space is shared with follows a link to it before
  // they have signed in, and arrives there once they have.
  await api(page.context()).share(space, "late@example.com");
  const address = `${APP}/spaces/${space.slug}`;
  const late = await visitor(browser, address, "late@example.com");
  await expect(late.page).toHaveURL(address);
  await expect(late.page.getByRole("heading", { level: 1 })).toHaveText(name);
});

test("the owner, already signed in, opens the prototype without signing in again", async ({
  page,
}) => {
  await signIn(page, OWNER);
  const { site } = await publish(page.context(), "Direct");

  await page.goto(`${site}/pricing/`);

  await expect(page).toHaveURL(`${site}/pricing/`);
  await expect(page.locator("h1")).toHaveText("Pricing");
});

test("someone who signs in with an account the space is not shared with is told so, and changes it for the one that is", async ({
  page,
  browser,
}) => {
  await signIn(page, OWNER);
  const { space, prototype, site } = await publish(page.context(), "Private");
  await api(page.context()).share(space, "right@example.com");
  await page.goto(`${site}/`);
  await expect(page.locator("h1")).toHaveText("Hero");

  const visit = await visitor(browser, `${site}/`, "wrong@example.com");
  const main = visit.page.getByRole("main");
  const told = `${APP}/visits/${prototype.id}`;
  await expect(visit.page).toHaveURL(told);
  await expect(main).toContainText(
    "You are using the account wrong@example.com",
  );
  const again = await visit.page.goto(`${site}/`);
  expect(again?.status()).toBe(404);
  await expect(visit.page).toHaveURL(told);

  // The identity provider knows them: it asks all the same.
  await visit.page.getByRole("link", { name: "Change account" }).click();
  await prove(visit.page, "right@example.com");

  await expect(visit.page).toHaveURL(`${site}/`);
  await expect(visit.page.locator("h1")).toHaveText("Hero");
});

test("what opens one prototype to a guest opens no other, even one shared with them", async ({
  page,
  browser,
}) => {
  await signIn(page, OWNER);
  const first = await publish(page.context(), "First");
  const second = await publish(page.context(), "Second");
  await api(page.context()).share(first.space, "both@example.com");
  await api(page.context()).share(second.space, "both@example.com");

  const visit = await visitor(browser, `${first.site}/`, "both@example.com");
  await expect(visit.page.locator("h1")).toHaveText("Hero");
  // Not a visit: a page of the first prototype asking for the second.
  const asked = await visit.page.request.get(`${second.site}/`);
  const same = await visit.page.request.get(`${first.site}/`);

  expect(asked.status()).toBe(401);
  expect(same.status()).toBe(200);
});

test("an owner lets a guest in from the pages of the space, then takes that back: the guest is told that nothing opens when they reload", async ({
  page,
  browser,
}) => {
  await signIn(page, OWNER);
  const { space, site } = await publish(page.context(), "Revoked");
  await page.goto(`/spaces/${space.slug}`);
  await page.getByRole("link", { name: "Access", exact: true }).click();
  await page.getByRole("textbox").fill("former@example.com");
  await page.getByRole("button", { name: "Give access" }).click();
  const line = page.getByRole("listitem").filter({ hasText: "former@" });
  await expect(line).toBeVisible();
  const visit = await visitor(browser, `${site}/`, "former@example.com");
  await expect(visit.page.locator("h1")).toHaveText("Hero");

  await page.getByRole("button", { name: "Remove former@example.com" }).click();
  await expect(line).toHaveCount(0);
  const reloaded = await visit.page.reload();

  expect(reloaded?.status()).toBe(404);
  await expect(visit.page.locator("h1")).toHaveText(
    "Nothing to open here with this account",
  );
});

test("an owner opens a prototype to anyone: someone who is not signed in browses it, until the owner takes that back and a reload asks them to sign in", async ({
  page,
  browser,
}) => {
  await signIn(page, OWNER);
  const { space, prototype, site } = await publish(page.context(), "Public");
  await page.goto(`/spaces/${space.slug}/prototypes/${prototype.id}`);
  const context = await browser.newContext();
  const passer = await context.newPage();

  await page.getByRole("link", { name: "Open it to anyone" }).click();
  await page.getByRole("button", { name: "Make public" }).click();
  await expect(page.getByText("Anyone who has the link can")).toBeVisible();
  await passer.goto(`${site}/`);

  await expect(passer).toHaveURL(`${site}/`);
  await expect(passer.locator("h1")).toHaveText("Hero");
  await expect(passer.locator("h1")).toHaveCSS("color", "rgb(0, 128, 0)");
  await passer.getByRole("link", { name: "Pricing" }).click();
  await expect(passer.locator("h1")).toHaveText("Pricing");
  // Nobody asked who they are, nor keeps anything in their browser.
  expect(await context.cookies()).toEqual([]);

  await page.getByRole("button", { name: "Back to private" }).click();
  await expect(page.getByText("Nobody but you can open it.")).toBeVisible();
  await passer.reload();

  await prove(passer, "passer@example.com");
  await expect(passer.locator("h1")).toHaveText(
    "Nothing to open here with this account",
  );
});

test("a guest who reloads sees the version the owner has just published", async ({
  page,
  browser,
}) => {
  await signIn(page, OWNER);
  const { space, prototype, site } = await publish(page.context(), "Next");
  await api(page.context()).share(space, "reader@example.com");
  const visit = await visitor(browser, `${site}/`, "reader@example.com");
  await expect(visit.page.locator("h1")).toHaveText("Hero");

  await publishVersion(page.context(), APP, prototype, [
    fileOf("index.html", "<!doctype html><h1>Hero, again</h1>"),
  ]);
  await visit.page.reload();

  await expect(visit.page.locator("h1")).toHaveText("Hero, again");
});
