import { OLDEST_NODE } from "./contract.ts";

// Run before anything else of the script, as main.ts imports it first: an
// older Node fails on what the rest is made of, and does not say why.
const { node } = process.versions;
if (Number.parseInt(node, 10) < OLDEST_NODE) {
  console.error(
    `Nothing was published: this needs Node ${OLDEST_NODE} or later, and ` +
      `runs on Node ${node}. Run it again with a later one.`,
  );
  process.exit(2);
}
