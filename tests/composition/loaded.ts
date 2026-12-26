import { writeFileSync } from "node:fs";
import { registerHooks } from "node:module";

// Loaded first into the application or the sweep, through NODE_OPTIONS:
// writes the address of each module that it imports or requires to the
// file that LOADED names, a line for each, once it exits.
const loaded: string[] = [];

registerHooks({
  resolve(specifier, context, next) {
    const resolved = next(specifier, context);
    loaded.push(resolved.url);
    return resolved;
  },
});

process.once("exit", () => {
  const { LOADED } = process.env;
  if (LOADED !== undefined) writeFileSync(LOADED, loaded.join("\n"));
});
