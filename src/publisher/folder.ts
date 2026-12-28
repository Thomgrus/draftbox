// Not openAsBlob by name: a Node too old to have it would end there,
// before oldest-node.ts says why.
import fs from "node:fs";
import { readdir, realpath, stat } from "node:fs/promises";
import { join, sep } from "node:path";
import { isHidden, type SiteFile, siteOf } from "../browser/site.ts";

// The site that a folder of this machine holds, and what of the folder is
// not in it, each by its path there: what is hidden, and the links that do
// not lead to a file or a folder of it that is not hidden. Nothing of the
// files is read before their bytes are asked for. Rejects when the folder,
// or one in it, cannot be read.
export async function siteAt(folder: string): Promise<{
  readonly site: readonly SiteFile[];
  readonly left: readonly string[];
}> {
  const root = await realpath(folder);
  const inside = join(root, sep);
  const files: SiteFile[] = [];
  const left: string[] = [];

  // Where a name of a folder leads, once links are followed, or undefined
  // when that is not for the site.
  async function reached(at: string) {
    const real = await realpath(at).catch(() => undefined);
    return real?.startsWith(inside) &&
      !real.slice(inside.length).split(sep).some(isHidden)
      ? { real, is: await stat(real) }
      : undefined;
  }

  // above: the folder and those it is in, up to the root. A link to one
  // of them leads round for ever.
  async function read(above: readonly [string, ...string[]], path: string) {
    for (const name of await readdir(above[0])) {
      const found = isHidden(name)
        ? undefined
        : await reached(join(above[0], name));
      if (found?.is.isFile()) {
        const bytes = await fs.openAsBlob(found.real);
        files.push({ path: `${path}${name}`, bytes });
      } else if (found?.is.isDirectory() && !above.includes(found.real)) {
        await read([found.real, ...above], `${path}${name}/`);
      } else {
        left.push(`${path}${name}`);
      }
    }
  }

  await read([root], "");
  return { site: siteOf(files), left };
}
