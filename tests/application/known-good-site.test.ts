import { expect, test } from "vitest";
import { knownGoodSite } from "../../src/application/known-good-site.ts";
import { contentOf } from "../contracts/prototype-file-store.ts";

test("the site that is known to be good is one page, told as it is", async () => {
  const page = await knownGoodSite("");

  if (page?.kind !== "file") throw new Error("no page");
  const bytes = await new Response(await page.content()).bytes();
  expect(new TextDecoder().decode(bytes)).toContain("<p>draftbox</p>");
  expect(page.file).toEqual(contentOf(bytes));
  expect(page.contentType).toBe("text/html; charset=utf-8");
  expect(await knownGoodSite("other.html")).toBeUndefined();
});
