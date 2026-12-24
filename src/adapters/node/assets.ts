import { readdir, readFile } from "node:fs/promises";

// The files of a directory, each under its name. Not those whose name
// starts with a dot, which a system or an editor leaves there.
export async function readAssets(
  directory: URL,
): Promise<ReadonlyMap<string, Uint8Array<ArrayBuffer>>> {
  const names = (await readdir(directory)).filter(
    (name) => !name.startsWith("."),
  );
  const files = await Promise.all(
    names.map(async (name) => {
      const bytes = await readFile(new URL(name, directory));
      return [name, new Uint8Array(bytes)] as const;
    }),
  );
  return new Map(files);
}
