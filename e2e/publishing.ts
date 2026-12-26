// What publishes a site through the API, as the pages of the application
// will: with the cookies of the browser, and from the origin of the
// application.
import { createHash } from "node:crypto";
import { type BrowserContext, expect } from "@playwright/test";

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
