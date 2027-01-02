// Has TLC check one model, the one of removing what a prototype no longer
// needs or the one of what an agent may do through /mcp, under each of
// its configurations. The design holds. Each design it guards against breaks
// the invariant it is there for, since a check that was never seen to
// fail shows nothing.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  renameSync,
  rmSync,
} from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";

const HOLDS = "Model checking completed. No error has been found.";

function breaks(invariant: string): string {
  return `Invariant ${invariant} is violated.`;
}

// What TLC is to say of the model of removal under each configuration.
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

// What it is to say of the model of authorization.
const AUTHORIZATION = {
  // One grant, three refresh tokens one after the other, and a rogue that
  // takes what the agent holds.
  Authorization: HOLDS,
  // Two grants side by side, one refresh token each, nothing taken.
  TwoGrants: HOLDS,
  NoPkce: breaks("CodeToStarter"),
  CodeReusable: breaks("CodeUsedOnce"),
  CodeRaced: breaks("CodeUsedOnce"),
  RefreshKept: breaks("TakenAnswersNothing"),
  ReuseUndetected: breaks("TakenAnswersNothing"),
  ConsumeRaced: breaks("TakenAnswersNothing"),
  UsedForgotten: breaks("TakenAnswersNothing"),
  AudienceUnchecked: breaks("ForMcpOnly"),
  RightsAtGrant: breaks("WithinRights"),
  ProviderSessionTrusted: breaks("MadeSignedIn"),
  ConsentRemembered: breaks("Approved"),
  GrantRowOnly: breaks("OverAnswersNothing"),
  AccessTokensOnly: breaks("OverAnswersNothing"),
  TicketUntied: breaks("OverAnswersNothing"),
  TicketOutlasts: breaks("OverAnswersNothing"),
  ProposalIsBearer: breaks("NeverShares"),
  ProposalRaced: breaks("ConfirmedOnce"),
  ProposalUntied: breaks("OverProposesNothing"),
  ProposalOutlasts: breaks("OverProposesNothing"),
  RightsAtProposal: breaks("ConfirmWithinRights"),
  CookieOnMcp: breaks("TokenOnly"),
  TokenOnBrowserRoutes: breaks("NeverShares"),
  TokenMakesPublic: breaks("NeverMakesPublic"),
  // No fault of the design: the trace is an agent that goes on working
  // once the session of the person is over, which the design means to
  // allow.
  AgentWorksSignedOut: breaks("IdleSignedOut"),
  // The other choice, where the end of a session ends the grants: no
  // agent works past it.
  SignOutEndsGrants: HOLDS,
};

const MODELS = { Deletion: EXPECTED, Authorization: AUTHORIZATION };

function known(name: string | undefined): name is keyof typeof MODELS {
  return name !== undefined && Object.hasOwn(MODELS, name);
}

const [jar, name] = process.argv.slice(2);
if (jar === undefined || !known(name))
  throw new Error(
    `usage: check.ts <tla2tools.jar> <${Object.keys(MODELS).join(" | ")}>`,
  );

// Most of a run is Java loading the classes of TLC. A first run writes
// them down as Java lays them out, and the others start from that file.
// It is good for one TLC and one Java: others get a file of their own.
const { JAVA_HOME } = process.env;
const archive = join(
  import.meta.dirname,
  "../.dev/model",
  `tlc-${createHash("sha256")
    .update(`${jar}\n${JAVA_HOME}`)
    .digest("hex")
    .slice(0, 16)}.jsa`,
);

// What TLC says of a model under one configuration.
function tlc(
  tools: string,
  module: string,
  configuration: string,
  classes: string,
): Promise<string> {
  const { promise, resolve, reject } = Promise.withResolvers<string>();
  // TLC unpacks the modules of its library where Java keeps temporary
  // files, under their own names: two runs sharing that folder read
  // each other's half-written files.
  const own = mkdtempSync(join(tmpdir(), "tlc-"));
  execFile(
    "java",
    [
      `-Djava.io.tmpdir=${own}`,
      // Each run is over in seconds: a Java that starts fast gets there
      // sooner than one that ends up running fast.
      "-XX:+UseSerialGC",
      "-XX:TieredStopAtLevel=1",
      classes,
      "-cp",
      tools,
      "tlc2.TLC",
      "-metadir",
      own,
      "-config",
      `${configuration}.cfg`,
      `${module}.tla`,
    ],
    { cwd: import.meta.dirname, encoding: "utf8" },
    (error, stdout) => {
      rmSync(own, { recursive: true, force: true });
      // TLC ends with a status of its own when the model breaks, which is
      // read from what it says. Java that did not start has no status.
      if (error !== null && typeof error.code !== "number") reject(error);
      else resolve(stdout);
    },
  );
  return promise;
}

const tools = jar;
const model = name;
const waiting = Object.entries(MODELS[model]);
let failed = false;

// Whether TLC says of one configuration what it is to say.
async function check(
  [configuration, expected]: [string, string],
  classes: string,
): Promise<void> {
  const said = await tlc(tools, model, configuration, classes);
  if (said.includes(expected)) {
    console.log(`${configuration}: ${expected}`);
  } else {
    failed = true;
    console.error(`${configuration}: expected "${expected}", TLC said:`);
    console.error(said);
  }
}

// One configuration after another, for as long as one waits.
async function worker(classes: string): Promise<void> {
  for (let next = waiting.shift(); next; next = waiting.shift()) {
    await check(next, classes);
  }
}

const first = waiting.shift();
if (!existsSync(archive) && first !== undefined) {
  const folder = dirname(archive);
  mkdirSync(folder, { recursive: true });
  for (const other of readdirSync(folder)) {
    if (!other.startsWith(basename(archive))) {
      rmSync(join(folder, other), { force: true });
    }
  }
  // Another check may be writing the same file: each writes one of its
  // own, and the name changes once it is whole. A Java that could not
  // write it leaves the next run to try again.
  const mine = `${archive}.${process.pid}`;
  await check(first, `-XX:ArchiveClassesAtExit=${mine}`);
  if (existsSync(mine)) renameSync(mine, archive);
} else if (first !== undefined) {
  waiting.unshift(first);
}
// Java says so and goes on without a file it cannot read.
await Promise.all(
  Array.from({ length: availableParallelism() }, () =>
    worker(`-XX:SharedArchiveFile=${archive}`),
  ),
);
process.exitCode = failed ? 1 : 0;
