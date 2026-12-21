// Checks that a failing test makes the test run fail. Nothing else would
// notice if it stopped: every other check would go on passing.
import { spawnSync } from "node:child_process";

const run = spawnSync(
  "pnpm",
  ["exec", "vitest", "run", "--config", "tests/guard/vitest.config.ts"],
  { encoding: "utf8" },
);

const failedItsOneTest = /Tests\s+1 failed \(1\)/.test(run.stdout);

if (run.status !== 1 || !failedItsOneTest) {
  console.error(
    `A run with one failing test exited with ${run.status}, not with 1 after failing that test:\n${run.stdout}${run.stderr}`,
  );
  process.exit(1);
}
