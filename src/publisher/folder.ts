// Not openAsBlob by name: a Node too old to have it would end there,
// before oldest-node.ts says why.
import fs from "node:fs";
import { join, sep } from "node:path";
import { isHidden, type SiteFile, siteOf } from "../browser/site.ts";
import { LIMITS } from "../domain/limits.ts";
import type { Result } from "../domain/result.ts";

// How many names are looked at, each wherever links lead to it. Folders
// that link to one another make more paths than can ever be followed, with
// files at their end or not. A built site has a few names for each file.
const NAMES = 10 * LIMITS.filesPerVersion;

// How many hidden names are passed over, counted apart so that a site is
// not refused for them. They are only listed, which costs less, but again
// for each link that leads to their folder.
const HIDDEN_NAMES = 10 * NAMES;

// The site that a folder of this machine holds, and what of the folder is
// not in it, each by its path there: what is hidden, and the links that do
// not lead to a file or a folder of it that is not hidden. Nothing of the
// files is read before their bytes are asked for. Goes no further once
// there is more than a version has. Rejects when the folder, or one in it,
// cannot be read.
// Nothing else goes on meanwhile, so it waits for the file system in place:
// in turn through other threads, each name takes several times as long.
export async function siteAt(folder: string): Promise<
  Result<
    {
      readonly site: readonly SiteFile[];
      readonly left: readonly string[];
    },
    "too-many-files"
  >
> {
  const root = fs.realpathSync.native(folder);
  const inside = join(root, sep);
  const files: SiteFile[] = [];
  const left: string[] = [];
  let names = 0;
  let hidden = 0;

  // Where a name of a folder leads, once links are followed, or undefined
  // when that is not for the site.
  function reached(at: string) {
    let real: string;
    try {
      real = fs.realpathSync.native(at);
    } catch {
      return undefined;
    }
    return real.startsWith(inside) &&
      !real.slice(inside.length).split(sep).some(isHidden)
      ? { real, is: fs.statSync(real) }
      : undefined;
  }

  // above: the folder and those it is in, up to the root. A link to one
  // of them leads round for ever. Resolves to whether all of it was read.
  async function read(
    above: readonly [string, ...string[]],
    path: string,
  ): Promise<boolean> {
    for (const name of fs.readdirSync(above[0])) {
      if (isHidden(name)) {
        hidden += 1;
        if (hidden > HIDDEN_NAMES) return false;
        left.push(`${path}${name}`);
        continue;
      }
      names += 1;
      if (names > NAMES) return false;
      const found = reached(join(above[0], name));
      if (found?.is.isFile()) {
        if (files.length === LIMITS.filesPerVersion) return false;
        const bytes = await fs.openAsBlob(found.real);
        files.push({ path: `${path}${name}`, bytes });
      } else if (found?.is.isDirectory() && !above.includes(found.real)) {
        const whole = await read([found.real, ...above], `${path}${name}/`);
        if (!whole) return false;
      } else {
        left.push(`${path}${name}`);
      }
    }
    return true;
  }

  return (await read([root], ""))
    ? { ok: true, value: { site: siteOf(files), left } }
    : { ok: false, error: "too-many-files" };
}
