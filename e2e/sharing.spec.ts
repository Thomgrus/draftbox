import { createHash } from "node:crypto";
import {
  type APIRequestContext,
  type BrowserContext,
  expect,
  type Page,
  test,
} from "@playwright/test";
import { APP, PROTOTYPES } from "../playwright.config.ts";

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

// Fills the pages of the identity provider of this machine, where anyone
// is who they say they are, until it sends the browser back.
async function prove(page: Page, email: string) {
  await page.locator('input[name="login"]').fill(email);
  await page.locator('input[name="password"]').fill("any");
  await page.locator('button[type="submit"]').click();
  await page.locator('button[type="submit"]').click();
}

// Signs someone in at the application, in a browser.
async function signIn(page: Page, email: string) {
  await page.goto("/sign-in");
  await prove(page, email);
  await page.waitForURL(`${APP}/**`);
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
    put: (path: string) => request.put(path, { headers }),
  };
}

// Creates a space and a prototype in it, and publishes the site as its
// first version. Gives the space and the address of the prototype.
async function publish(context: BrowserContext, name: string) {
  const { request, post } = api(context);
  const space = await post("/api/spaces", { name });
  const prototype = await post(`/api/spaces/${space.slug}/prototypes`, {
    label: "Hero",
  });
  const files = SITE.map(({ path, hash, size }) => ({ path, hash, size }));
  const versions = `/api/prototypes/${prototype.id}/versions`;
  const prepared = await post(`${versions}/prepare`, { files });
  for (const { hash, upload } of prepared.missing) {
    await send(
      request,
      upload,
      SITE.find((file) => file.hash === hash),
    );
  }
  await post(versions, { files });
  return { space, site: `https://${prototype.id}.${PROTOTYPES}` };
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

test("someone signs in with the identity provider, and out", async ({
  page,
}) => {
  await signIn(page, "someone@example.com");

  const session = await page.request.get("/api/session");
  expect(await session.json()).toEqual({ email: "someone@example.com" });

  const out = await page.request.delete("/api/session", {
    headers: { origin: APP },
  });
  expect(out.status()).toBe(204);
  expect((await page.request.get("/api/session")).status()).toBe(401);
});

test("an owner publishes a prototype and shares it; the guest signs in on the way and browses it", async ({
  page,
  browser,
}) => {
  await signIn(page, OWNER);
  const { space, site } = await publish(page.context(), "Landing");
  const guest = `guest-${Date.now()}@example.com`;
  const shared = await api(page.context()).put(
    `/api/spaces/${space.slug}/viewers/${guest}`,
  );
  expect(shared.status()).toBe(204);

  const elsewhere = await browser.newContext();
  const visit = await elsewhere.newPage();
  await visit.goto(`${site}/`);
  await prove(visit, guest);

  await expect(visit).toHaveURL(`${site}/`);
  await expect(visit.locator("h1")).toHaveText("Hero");
  await expect(visit.locator("h1")).toHaveCSS("color", "rgb(0, 128, 0)");
  await visit.getByRole("link", { name: "Pricing" }).click();
  await expect(visit).toHaveURL(`${site}/pricing/`);
  await expect(visit.locator("h1")).toHaveText("Pricing");
  await elsewhere.close();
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

  const elsewhere = await browser.newContext();
  const visit = await elsewhere.newPage();
  await visit.goto(`${site}/`);
  await prove(visit, `stranger-${Date.now()}@example.com`);

  // Sent back to the prototype with a pass that opens nothing.
  await visit.waitForURL(`${site}/**`);
  await expect(visit.locator("h1")).toHaveCount(0);
  const again = await visit.goto(`${site}/`);
  expect(again?.status()).toBe(404);
  await elsewhere.close();
});

test("a visit to one prototype does not open another", async ({
  page,
  browser,
}) => {
  await signIn(page, OWNER);
  const shared = await publish(page.context(), "Shared");
  const kept = await publish(page.context(), "Kept");
  const guest = `guest-${Date.now()}@example.com`;
  await api(page.context()).put(
    `/api/spaces/${shared.space.slug}/viewers/${guest}`,
  );

  const elsewhere = await browser.newContext();
  const visit = await elsewhere.newPage();
  await visit.goto(`${shared.site}/`);
  await prove(visit, guest);
  await expect(visit.locator("h1")).toHaveText("Hero");
  const other = await visit.goto(`${kept.site}/`);

  expect(other?.status()).toBe(404);
  await elsewhere.close();
});
