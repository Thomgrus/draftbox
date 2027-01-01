// What publishes a site through the API, as the pages of the application
// will: with the cookies of the browser, and from the origin of the
// application.
import { createHash } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { type BrowserContext, expect, type Page } from "@playwright/test";
import { prove } from "./identity.ts";

// A file of a site, under its path.
export function fileOf(path: string, text: string) {
  const bytes = Buffer.from(text);
  return {
    path,
    bytes,
    hash: createHash("sha256").update(bytes).digest("hex"),
    size: bytes.length,
  };
}

type Site = readonly ReturnType<typeof fileOf>[];

// Publishes the site as the next version of a prototype of the application
// at origin.
export async function publishVersion(
  context: BrowserContext,
  origin: string,
  prototype: { readonly id: string },
  site: Site,
) {
  const { request } = context;
  const headers = { origin };
  async function post(path: string, data: unknown) {
    const response = await request.post(`${origin}${path}`, { data, headers });
    expect(response.status(), path).toBeLessThan(300);
    return response.json();
  }
  const files = site.map(({ path, hash, size }) => ({ path, hash, size }));
  const versions = `/api/prototypes/${prototype.id}/versions`;
  const prepared = await post(`${versions}/prepare`, { files });
  for (const { hash, upload } of prepared.missing) {
    const file = site.find((one) => one.hash === hash);
    if (file === undefined) throw new Error("asked for a file nobody has");
    const sent = await request.put(upload.url, {
      headers: upload.headers,
      data: file.bytes,
    });
    expect(sent.status()).toBe(200);
  }
  await post(versions, { files });
}

// Makes directory a folder that holds these files and no other, each
// under its path, for someone to choose in a browser.
export function folderOf(
  directory: string,
  files: Readonly<Record<string, string>>,
): string {
  rmSync(directory, { recursive: true, force: true });
  mkdirSync(directory, { recursive: true });
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(directory, path)), { recursive: true });
    writeFileSync(join(directory, path), text);
  }
  return directory;
}

// Unfolds the form that publishes, on the page of a prototype that has a
// version already.
export const unfold = (page: Page) =>
  page.getByText(/^(Publish a version|Publier une version)$/).click();

// Signs the owner in and brings them to the page of a prototype of a new
// space, both made through the API: setup. Tells what the pages complain
// of in the console meanwhile, where the site of the prototype is, and
// how to delete the space, which keeps the owner below the most spaces
// one may own over a whole run.
export async function onPrototypePage(page: Page, name: string) {
  const complaints: string[] = [];
  page.on("pageerror", (error) => complaints.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") complaints.push(message.text());
  });
  await page.goto("/sign-in");
  await prove(page, "owner@example.com");
  await page.getByLabel(/^(Account|Compte)/).waitFor();
  const headers = { origin: new URL(page.url()).origin };
  const made = await page.request.post("/api/spaces", {
    data: { name },
    headers,
  });
  const space = await made.json();
  const added = await page.request.post(
    `/api/spaces/${space.slug}/prototypes`,
    { data: { label: "Hero" }, headers },
  );
  const prototype = await added.json();
  await page.goto(`/spaces/${space.slug}/prototypes/${prototype.id}`);
  return {
    complaints,
    // As the page tells it, without the slash it ends with.
    site: (await page.locator("code").first().innerText()).slice(0, -1),
    async discard() {
      const deleted = await page.request.delete(`/api/spaces/${space.slug}`, {
        headers,
      });
      expect(deleted.status()).toBe(204);
    },
  };
}
