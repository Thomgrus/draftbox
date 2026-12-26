// Has TLC check the model of removing what a prototype no longer needs
// under each of its configurations. The design holds. Each design it
// guards against breaks the invariant it is there for, since a check that
// was never seen to fail shows nothing.
import { execFile } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";

const HOLDS = "Model checking completed. No error has been found.";

function breaks(invariant: string): string {
  return `Invariant ${invariant} is violated.`;
}

// What TLC is to say of the model under each configuration.
const EXPECTED = {
  Deletion: HOLDS,
  // What ends up removed, with fewer versions kept: TLC takes much longer
  // to check that something ends up happening than that nothing goes
  // wrong.
  Removal: HOLDS,
  SweepAtOnce: breaks("LeftoversKnown"),
  IdTakenAgain: breaks("PublishedFilesKept"),
  TrimRemovesAll: breaks("PublishedFilesKept"),
  TrimRemovesUnused: breaks("ToldKept"),
  TrustEarlyLook: breaks("PublishedFilesKept"),
  IgnoreMarks: breaks("PublishedFilesKept"),
  SweepClaimed: breaks("UnusedKnown"),
  ClaimMissingOnly: breaks("ToldKept"),
  ClaimMarked: breaks("ToldKept"),
  LateRemoval: breaks("PublishedFilesKept"),
};

const [jar] = process.argv.slice(2);
if (jar === undefined) throw new Error("usage: check.ts <tla2tools.jar>");

// What TLC says of the model under one configuration.
function tlc(tools: string, configuration: string): Promise<string> {
  const { promise, resolve, reject } = Promise.withResolvers<string>();
  execFile(
    "java",
    [
      // Each run is over in seconds: a Java that starts fast gets there
      // sooner than one that ends up running fast.
      "-XX:+UseSerialGC",
      "-XX:TieredStopAtLevel=1",
      "-cp",
      tools,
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
    (error, stdout) => {
      // TLC ends with a status of its own when the model breaks, which is
      // read from what it says. Java that did not start has no status.
      if (error !== null && typeof error.code !== "number") reject(error);
      else resolve(stdout);
    },
  );
  return promise;
}

const waiting = Object.entries(EXPECTED);
let failed = false;

// One configuration after another, for as long as one waits.
async function worker(tools: string): Promise<void> {
  for (let next = waiting.shift(); next; next = waiting.shift()) {
    const [configuration, expected] = next;
    const said = await tlc(tools, configuration);
    if (said.includes(expected)) {
      console.log(`${configuration}: ${expected}`);
    } else {
      failed = true;
      console.error(`${configuration}: expected "${expected}", TLC said:`);
      console.error(said);
    }
  }
}

await Promise.all(
  Array.from({ length: availableParallelism() }, () => worker(jar)),
);
process.exitCode = failed ? 1 : 0;
