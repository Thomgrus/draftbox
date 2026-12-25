import { createHash } from "node:crypto";
import {
  type APIRequestContext,
  type Browser,
  type BrowserContext,
  expect,
  type Page,
  test,
} from "@playwright/test";
import { APP, PROTOTYPES } from "../playwright.config.ts";
import { prove } from "./identity.ts";

const OWNER = "owner@example.com";

const PAGE = `<!doctype html>
<link rel="stylesheet" href="style.css">
<h1>Hero</h1>
<a href="pricing/">Pricing</a>`;
const STYLE = "h1 { color: rgb(0, 128, 0); }";
const PRICING = "<!doctype html><h1>Pricing</h1>";

function fileOf(path: string, text: string) {
  const bytes = Buffer.from(text);
  return {
    path,
    bytes,
    hash: createHash("sha256").update(bytes).digest("hex"),
    size: bytes.length,
  };
}

const SITE = [
  fileOf("index.html", PAGE),
  fileOf("style.css", STYLE),
  fileOf("pricing/index.html", PRICING),
];
type Site = typeof SITE;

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

async function send(
  request: APIRequestContext,
  upload: { url: string; headers: Record<string, string> },
  file: { bytes: Buffer } | undefined,
) {
  if (file === undefined) throw new Error("asked for a file nobody has");
  const sent = await request.put(upload.url, {
    headers: upload.headers,
    data: file.bytes,
  });
  expect(sent.status()).toBe(200);
}

// Publishes the site as the next version of a prototype.
async function publishVersion(
  context: BrowserContext,
  prototype: { id: string },
  site: Site,
) {
  const { request, post } = api(context);
  const files = site.map(({ path, hash, size }) => ({ path, hash, size }));
  const versions = `/api/prototypes/${prototype.id}/versions`;
  const prepared = await post(`${versions}/prepare`, { files });
  for (const { hash, upload } of prepared.missing) {
    await send(
      request,
      upload,
      site.find((file) => file.hash === hash),
    );
  }
  await post(versions, { files });
}

// Creates a space and a prototype in it, and publishes the site as its
// first version. Gives the space, the prototype and its address.
async function publish(context: BrowserContext, name: string) {
  const { post } = api(context);
  const space = await post("/api/spaces", { name });
  const prototype = await post(`/api/spaces/${space.slug}/prototypes`, {
    label: "Hero",
  });
  await publishVersion(context, prototype, SITE);
  return { space, prototype, site: `https://${prototype.id}.${PROTOTYPES}` };
}

// A browser of someone else, who goes to an address and signs in on the
// way.
async function visitor(browser: Browser, url: string, email: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  // The status of each answer the page got from the prototype.
  const statuses: number[] = [];
  page.on("response", (response) => {
    if (response.url().startsWith(new URL(url).origin)) {
      statuses.push(response.status());
    }
  });
  await page.goto(url);
  await prove(page, email);
  await page.waitForURL(`${new URL(url).origin}/**`);
  await page.waitForLoadState();
  return { page, statuses };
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

test("someone the space is not shared with finds nothing at the address of the prototype", async ({
  page,
  browser,
}) => {
  await signIn(page, OWNER);
  const { site } = await publish(page.context(), "Private");
  await page.goto(`${site}/`);
  await expect(page.locator("h1")).toHaveText("Hero");

  const visit = await visitor(browser, `${site}/`, "stranger@example.com");
  const first = visit.statuses.at(-1);
  const again = await visit.page.goto(`${site}/`);

  expect(first).toBe(404);
  expect(again?.status()).toBe(404);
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

test("an owner lets a guest in from the pages of the space, then takes that back: the guest finds nothing when they reload", async ({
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
  await expect(visit.page.locator("h1")).toHaveCount(0);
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

  await publishVersion(page.context(), prototype, [
    fileOf("index.html", "<!doctype html><h1>Hero, again</h1>"),
  ]);
  await visit.page.reload();

  await expect(visit.page.locator("h1")).toHaveText("Hero, again");
});
