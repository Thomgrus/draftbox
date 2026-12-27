// The image installs its production dependencies on the platform that
// builds it, and ships them as they are to amd64 and arm64 alike, where no
// test runs them. That holds as long as none is made for one platform or
// builds itself on install: this reports those that are, as pnpm resolved
// them from the lockfile. A script that pnpm-workspace.yaml forbids, as
// one that only warns, is never run, here or in the image.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

const Manifest = z.object({
  name: z.string(),
  os: z.unknown().optional(),
  cpu: z.unknown().optional(),
  libc: z.unknown().optional(),
  scripts: z.record(z.string(), z.string()).optional(),
});

// The scripts that npm and pnpm run when they install a package.
const INSTALLING = ["preinstall", "install", "postinstall"];

const pnpm = (...args: string[]) =>
  execFileSync("pnpm", args, { encoding: "utf8" });

const forbidden = new Set(
  Object.entries(
    z
      .record(z.string(), z.boolean())
      .parse(JSON.parse(pnpm("config", "get", "allowBuilds", "--json"))),
  )
    .filter(([, allowed]) => !allowed)
    .map(([name]) => name),
);

const directories = pnpm("list", "--prod", "--depth", "Infinity", "--parseable")
  .split("\n")
  .filter((line) => line !== "" && line !== process.cwd());
// An output pnpm reshaped would otherwise pass for one that lists nothing.
if (directories.length === 0) throw new Error("pnpm lists no dependency");

function report(name: string, reasons: readonly string[]): void {
  console.error(
    `${name} is a production dependency with ${reasons.join(", ")}: ` +
      "the image would ship it built for one platform",
  );
  process.exitCode = 1;
}

for (const directory of directories) {
  const file = join(directory, "package.json");
  // Listed, and left out of this platform.
  if (!existsSync(file)) {
    report(directory, ["a platform of its own"]);
    continue;
  }
  const manifest = Manifest.parse(JSON.parse(readFileSync(file, "utf8")));
  const runs = !forbidden.has(manifest.name);
  const reasons = [
    ...["os", "cpu", "libc"].filter((field) => field in manifest),
    ...INSTALLING.filter(
      (script) => runs && manifest.scripts?.[script] !== undefined,
    ),
    ...(existsSync(join(directory, "binding.gyp")) ? ["binding.gyp"] : []),
  ];
  if (reasons.length > 0) report(manifest.name, reasons);
}
