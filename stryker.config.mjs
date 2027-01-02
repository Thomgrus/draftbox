const sources = ["src/**/*.ts", "src/**/*.tsx"];
// The tables are left out. What the tests run is the migrations, so no test
// sees a change to a constraint; the lint task does, as it fails when the
// tables ask for a migration that is not written.
// So are the entry points, the application, the sweep, the commands that
// take the pictures, that let the pages send files and that migrate, and the
// preload of telemetry: their tests run them as processes of their own, where no mutant is
// switched on. What they decide is in modules of their own.
// So is what the page of a prototype runs first in a browser, for the same
// reason: the tests in a browser run it, in a process of the browser. It
// finds the parts of the form in the document and hands them to form.ts,
// which decides everything and is mutated. And so is what an agent runs to
// publish a folder, which hands what its process was given to command.ts.
const excluded = [
  "!src/adapters/postgres/schema.ts",
  "!src/browser/main.ts",
  "!src/composition/allow-uploads.ts",
  "!src/composition/capture.ts",
  "!src/composition/main.ts",
  "!src/composition/migrate.ts",
  "!src/composition/sweep.ts",
  "!src/composition/telemetry.ts",
  "!src/publisher/main.ts",
];

// GitHub splits the files over runners, so that every mutant runs in minutes
// rather than ten. Shard k takes the files of group k that no group before it
// takes, and the last shard the files that no group takes: whatever the
// groups hold, each file runs in one shard. The groups only balance the time,
// as measured on GitHub. A mutant that compiles runs the tests that cover
// it, and type checking one costs more than that here: the checker takes
// half the processes of a runner, and the files with the most mutants
// that compile get a shard of their own.
const groups = [
  ["src/adapters/http/ui/pages.tsx"],
  ["src/adapters/http/ui/messages.ts"],
  ["src/adapters/http/ui/**/*.ts", "src/adapters/http/ui/**/*.tsx"],
  [
    "src/domain/agent.ts",
    "src/domain/prototype.ts",
    "src/domain/serving.ts",
    "src/domain/space.ts",
    "src/domain/version.ts",
  ],
  ["src/adapters/http/**/*.ts"],
  ["src/adapters/mcp/**/*.ts", "src/domain/session.ts"],
  ["src/domain/**/*.ts"],
  [
    "src/adapters/postgres/prototype-*.ts",
    "src/adapters/postgres/space-*.ts",
  ],
  ["src/adapters/postgres/**/*.ts"],
  ["src/adapters/authorization-server/**/*.ts", "src/adapters/s3/**/*.ts"],
  ["src/adapters/**/*.ts"],
  ["src/application/**/*.ts"],
];

const not = (patterns) => patterns.map((pattern) => `!${pattern}`);

const shards = [
  ...groups.map((group, k) => [...group, ...not(groups.slice(0, k).flat())]),
  [...sources, ...not(groups.flat())],
].map((shard) => [...shard, ...excluded]);

// MUTATE_SHARD is "index/total", the index counted from 0. A total that is
// not the number of shards fails, so that a runner added to or taken from
// the matrix cannot leave a shard unrun.
function mutate(shard) {
  if (shard === undefined) return [...sources, ...excluded];
  const [, index, total] = /^(\d+)\/(\d+)$/.exec(shard)?.map(Number) ?? [];
  if (total !== shards.length || !(index < total)) {
    throw new Error(
      `MUTATE_SHARD is "${shard}": expected "index/${shards.length}", ` +
        `the index from 0 to ${shards.length - 1}.`,
    );
  }
  return shards[index];
}

export default {
  plugins: [
    "@stryker-mutator/vitest-runner",
    "@stryker-mutator/typescript-checker",
  ],
  testRunner: "vitest",
  // A mutant that tsc refuses is no program anyone can ship: it is left
  // out, and no test is written for what a type already forbids. The
  // checker drops the options of tsconfig.json about unused and
  // unreachable code, so a mutant that only leaves code unused still runs.
  checkers: ["typescript"],
  mutate: mutate(process.env.MUTATE_SHARD),
  // Not copied to where the mutants run: a link to a folder, which Stryker
  // cannot copy, and which no test reads.
  ignorePatterns: [".claude/skills"],
  thresholds: { break: 100 },
};
