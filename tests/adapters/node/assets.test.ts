import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, onTestFinished, test } from "vitest";
import { readAssets } from "../../../src/adapters/node/assets.ts";

test("reads the files of a directory, each under its name, but for those a system hides", async () => {
  const directory = await mkdtemp(join(tmpdir(), "assets-"));
  onTestFinished(() => rm(directory, { recursive: true }));
  await writeFile(join(directory, "styles.css"), "body {}");
  await writeFile(join(directory, "icon.svg"), "<svg/>");
  await writeFile(join(directory, ".DS_Store"), "left by a system");

  const assets = await readAssets(pathToFileURL(`${directory}/`));

  expect(
    new Map([...assets].map(([name, bytes]) => [name, [...bytes]])),
  ).toEqual(
    new Map([
      ["icon.svg", [...new TextEncoder().encode("<svg/>")]],
      ["styles.css", [...new TextEncoder().encode("body {}")]],
    ]),
  );
});

test("fails when the directory is not there", async () => {
  const nowhere = pathToFileURL(join(tmpdir(), "assets-nowhere/"));

  await expect(readAssets(nowhere)).rejects.toThrow("ENOENT");
});
