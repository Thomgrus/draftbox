import { readdir, readFile } from "node:fs/promises";
import { relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

// The files of a directory and of the directories under it, each under its
// path from the directory, spelled with slashes. Not those with a name on
// the way that starts with a dot, which a system or an editor leaves there.
export async function readAssets(
  directory: URL,
): Promise<ReadonlyMap<string, Uint8Array<ArrayBuffer>>> {
  const root = fileURLToPath(directory);
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  const paths = entries
    .filter((entry) => entry.isFile())
    .map((entry) => relative(root, `${entry.parentPath}${sep}${entry.name}`))
    .map((path) => path.split(sep))
    .filter((names) => names.every((name) => !name.startsWith(".")));
  const files = await Promise.all(
    paths.map(async (names) => {
      const bytes = await readFile(new URL(names.join("/"), directory));
      return [names.join("/"), new Uint8Array(bytes)] as const;
    }),
  );
  return new Map(files);
}
