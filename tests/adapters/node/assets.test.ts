import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, onTestFinished, test } from "vitest";
import { readAssets } from "../../../src/adapters/node/assets.ts";

test("reads the files of a directory and of those under it, each under its path, but for those a system hides", async () => {
  const directory = await mkdtemp(join(tmpdir(), "assets-"));
  onTestFinished(() => rm(directory, { recursive: true }));
  await writeFile(join(directory, "styles.css"), "body {}");
  await writeFile(join(directory, "icon.svg"), "<svg/>");
  await writeFile(join(directory, ".DS_Store"), "left by a system");
  await mkdir(join(directory, "browser", "deep"), { recursive: true });
  await writeFile(join(directory, "browser", "main.js"), "export {};");
  await writeFile(join(directory, "browser", "deep", "a.js"), "1;");
  await writeFile(join(directory, "browser", ".DS_Store"), "left again");
  await mkdir(join(directory, ".cache"));
  await writeFile(join(directory, ".cache", "kept.js"), "left as well");

  const assets = await readAssets(pathToFileURL(`${directory}/`));

  expect(
    new Map([...assets].map(([name, bytes]) => [name, [...bytes]])),
  ).toEqual(
    new Map([
      ["browser/deep/a.js", [...new TextEncoder().encode("1;")]],
      ["browser/main.js", [...new TextEncoder().encode("export {};")]],
      ["icon.svg", [...new TextEncoder().encode("<svg/>")]],
      ["styles.css", [...new TextEncoder().encode("body {}")]],
    ]),
  );
});

test("fails when the directory is not there", async () => {
  const nowhere = pathToFileURL(join(tmpdir(), "assets-nowhere/"));

  await expect(readAssets(nowhere)).rejects.toThrow("ENOENT");
});
