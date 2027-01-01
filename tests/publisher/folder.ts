import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { onTestFinished } from "vitest";

// A link, as a file of a folder: where it leads, from where it is.
export const link = (to: string) => ({ to });

// A folder of this machine with these files, each under its path there,
// for the time of a test. Written in place: some hold hundreds of files, and
// waiting for each takes seconds on a busy machine.
export function folderOf(
  files: Record<string, string | Uint8Array | ReturnType<typeof link>>,
): string {
  const folder = mkdtempSync(join(tmpdir(), "draftbox-"));
  onTestFinished(() => rmSync(folder, { recursive: true }));
  for (const [path, held] of Object.entries(files)) {
    const at = join(folder, path);
    mkdirSync(dirname(at), { recursive: true });
    if (typeof held === "string" || held instanceof Uint8Array) {
      writeFileSync(at, held);
    } else {
      symlinkSync(held.to, at);
    }
  }
  return folder;
}
