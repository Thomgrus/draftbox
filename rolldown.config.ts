import { defineConfig } from "rolldown";
import { OLDEST_NODE } from "./src/publisher/contract.ts";

// The script that an agent downloads to publish a folder: one file that
// Node runs by itself. Readable, since whoever wants to know what it does
// reads it first: nothing is shortened, and it says where the source is.
export default defineConfig({
  input: "src/publisher/main.ts",
  platform: "node",
  output: {
    banner: `\
// Publishes a folder of this machine to draftbox, with a ticket that an
// agent was given for one prototype. It reads that folder and nothing else
// of the machine, and sends its files where draftbox says, but for what is
// hidden and for links that lead out of the folder. It needs
// Node ${OLDEST_NODE} or later, and no package.
// Built from https://github.com/Thomgrus/draftbox/tree/main/src/publisher`,
  },
});
