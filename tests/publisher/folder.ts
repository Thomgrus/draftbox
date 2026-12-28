import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { onTestFinished } from "vitest";

// A link, as a file of a folder: where it leads, from where it is.
export const link = (to: string) => ({ to });

// A folder of this machine with these files, each under its path there,
// for the time of a test.
export async function folderOf(
  files: Record<string, string | Uint8Array | ReturnType<typeof link>>,
): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "draftbox-"));
  onTestFinished(() => rm(folder, { recursive: true }));
  for (const [path, held] of Object.entries(files)) {
    const at = join(folder, path);
    await mkdir(dirname(at), { recursive: true });
    if (typeof held === "string" || held instanceof Uint8Array) {
      await writeFile(at, held);
    } else {
      await symlink(held.to, at);
    }
  }
  return folder;
}
