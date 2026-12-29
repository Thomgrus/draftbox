// The image builds with the Node and the pnpm that mise.toml names, which
// package.json names too for pnpm, and runs on an image of the same major
// version of Node. deploy/compose.yaml runs the storage and the major
// version of Postgres that the tests run on. Each is written in its own
// file, which its own tool keeps up to date: this reports the ones that no
// longer agree. That the image runs the very same Node, mise run
// image:smoke checks.
import { readFileSync } from "node:fs";
import manifest from "../package.json" with { type: "json" };

const DOCKERFILE = "Dockerfile";
const COMPOSE = "deploy/compose.yaml";

// What a pattern takes out of a file: one value, or a failure of the lint
// that names what it could not read.
function only(file: string, pattern: RegExp, what: string): string {
  const found = [...readFileSync(file, "utf8").matchAll(pattern)];
  const [match] = found;
  if (found.length !== 1 || match?.[1] === undefined) {
    throw new Error(`${file}: cannot read one ${what}`);
  }
  return match[1];
}

const node = only("mise.toml", /^node = "([^"]+)"$/gmu, "version of node");
const pnpm = only("mise.toml", /^pnpm = "([^"]+)"$/gmu, "version of pnpm");
const versitygw = only(
  "mise.toml",
  /^"github:versity\/versitygw" = "([^"]+)"$/gmu,
  "version of versitygw",
);
const versions = {
  "package.json packageManager": [manifest.packageManager, `pnpm@${pnpm}`],
  [`${DOCKERFILE} pnpm`]: [
    only(DOCKERFILE, /^FROM .*ghcr\.io\/pnpm\/pnpm:(\S+)@/gmu, "pnpm image"),
    pnpm,
  ],
  [`${DOCKERFILE} node`]: [
    only(DOCKERFILE, /^FROM .*\bnode:(\d\S*)-trixie-slim@/gmu, "node image"),
    node,
  ],
  [`${DOCKERFILE} runtime`]: [
    only(DOCKERFILE, /^FROM .*\/nodejs(\d+)-debian\d+:/gmu, "runtime image"),
    node.split(".")[0],
  ],
  [`${COMPOSE} versitygw`]: [
    only(COMPOSE, /^ *image: .*\/versitygw:v(\S+)@/gmu, "versitygw image"),
    versitygw,
  ],
  [`${COMPOSE} postgres`]: [
    only(COMPOSE, /^ *image: postgres:(\d+)\./gmu, "postgres image"),
    manifest.devDependencies["embedded-postgres"].split(".")[0],
  ],
};

for (const [where, [written, expected]] of Object.entries(versions)) {
  if (written !== expected) {
    console.error(
      `${where} is ${written}, mise.toml or package.json asks for ${expected}`,
    );
    process.exitCode = 1;
  }
}
