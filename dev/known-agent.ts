// Loaded before the application by dev/stack.ts, and by nothing an
// installation runs: stands for the network where the one client of
// dev/agent.ts publishes its document. The authorization server reaches no
// address of this machine to read one, and the application has no setting
// that would let it: what is changed here is the platform, around an
// application that is the one an installation runs. Every other request
// goes where it went.
import { documentAt } from "./agent.ts";

const reach = globalThis.fetch;

globalThis.fetch = (input, init) => {
  const document = documentAt(
    String(input instanceof Request ? input.url : input),
  );
  return document === undefined
    ? reach(input, init)
    : Promise.resolve(Response.json(document));
};
