// Biome wraps code at its lineWidth but leaves comments as written. This
// reports the comment lines it would have wrapped: over the width, and made of
// more than one word. A long URL alone on its line passes, and so does a
// Biome suppression, which has to stay on one line.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import biome from "../biome.json" with { type: "json" };

const width = biome.formatter.lineWidth;
const comment = /^\s*(?:\/\/|\/\*|\*)\s*(.*)$/u;

function isOverWidth(line: string): boolean {
  const text = comment.exec(line)?.[1];
  return (
    text !== undefined &&
    [...line].length > width &&
    /\s/u.test(text.trim()) &&
    !text.startsWith("biome-ignore")
  );
}

// The files Biome checks: tracked or new, not ignored, still on disk, and not
// generated.
const files = execFileSync(
  "git",
  [
    "ls-files",
    "-z",
    "--cached",
    "--others",
    "--exclude-standard",
    "*.ts",
    ":(exclude)*.queries.ts",
  ],
  { encoding: "utf8" },
)
  .split("\0")
  .filter((file) => existsSync(file));

for (const file of new Set(files)) {
  const lines = readFileSync(file, "utf8").split("\n");
  for (const [index, line] of lines.entries()) {
    if (isOverWidth(line)) {
      console.error(
        `${file}:${index + 1}: comment line is over ${width} columns, rewrap it`,
      );
      process.exitCode = 1;
    }
  }
}
