// Has TLC check the model of deleting a prototype under each of its
// configurations. The design holds. Each design it guards against breaks
// the invariant it is there for, since a check that was never seen to
// fail shows nothing.
import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const HOLDS = "Model checking completed. No error has been found.";

// What TLC is to say of the model under each configuration.
const EXPECTED = {
  Deletion: HOLDS,
  SweepAtOnce: "Invariant LeftoversKnown is violated.",
  IdTakenAgain: "Invariant PublishedFilesKept is violated.",
};

const [jar] = process.argv.slice(2);
if (jar === undefined) throw new Error("usage: check.ts <tla2tools.jar>");

let failed = false;
for (const [configuration, expected] of Object.entries(EXPECTED)) {
  const { stdout, error } = spawnSync(
    "java",
    [
      "-XX:+UseParallelGC",
      "-cp",
      jar,
      "tlc2.TLC",
      // Nothing is left beside the model.
      "-noGenerateSpecTE",
      "-metadir",
      mkdtempSync(join(tmpdir(), "tlc-")),
      "-config",
      `${configuration}.cfg`,
      "Deletion.tla",
    ],
    { cwd: import.meta.dirname, encoding: "utf8" },
  );
  // Java did not start.
  if (error !== undefined) throw error;
  if (stdout.includes(expected)) {
    console.log(`${configuration}: ${expected}`);
  } else {
    failed = true;
    console.error(`${configuration}: expected "${expected}", TLC said:`);
    console.error(stdout);
  }
}
process.exitCode = failed ? 1 : 0;
