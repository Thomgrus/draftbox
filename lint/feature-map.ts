// The skill verify-draftbox says, feature by feature, how to prove what
// the pages do. This reports the pages no feature tells of: each address
// the application answers with a page is to be written in a file of the
// map, with <slug> where the address has :slug.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as routes from "../src/adapters/http/ui/routes.ts";

const MAP = ".agents/skills/verify-draftbox/features";
const PAGES = "src/adapters/http/ui/pages.tsx";

const map = readdirSync(MAP)
  .map((file) => readFileSync(join(MAP, file), "utf8"))
  .join("\n");

// The addresses a browser gets with GET, by the names the pages give them.
const pages = readFileSync(PAGES, "utf8");
const named = [...pages.matchAll(/app\.get\(\s*(\w+)\s*,/gu)];
// Each is read, however it is written: one this cannot name is not let by.
if (named.length === 0 || named.length !== pages.split("app.get(").length - 1) {
  throw new Error(`${PAGES} answers at an address this cannot read`);
}

const addresses: Readonly<Record<string, unknown>> = routes;
let missing = 0;
for (const [, name = ""] of named) {
  const address = addresses[name];
  if (typeof address !== "string") {
    throw new Error(`${PAGES} answers at ${name}, which is no address`);
  }
  // A file the pages load, not a page.
  if (address === routes.ASSET) continue;
  const written = `\`${address.replaceAll(/:(\w+)/gu, "<$1>")}\``;
  if (!map.includes(written)) {
    console.error(`${MAP}: no feature tells of ${written}`);
    missing += 1;
  }
}
process.exitCode = missing === 0 ? 0 : 1;
