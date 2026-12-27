// What the pages tell of a client that acts, or would act, for someone:
// where it is described, and what it can do.
import type { AgentScope } from "../../../../domain/agent.ts";
import {
  agentDeletes,
  agentPublishes,
  agentReads,
  type Message,
} from "../messages.ts";

// What each scope lets a client do, in plain words.
export const DOES = {
  read: agentReads,
  publish: agentPublishes,
  delete: agentDeletes,
} satisfies Record<AgentScope, Message>;

// The address of the document that describes a client, which is its id, as
// the document is read there: two clients never share it, whatever they
// call themselves. The scheme is always the same, and left out.
export function addressOf({ host, pathname, search }: URL) {
  return { host, rest: `${pathname}${search}` };
}

// That address, its host first to see: whoever holds the host answers for
// the client, and the rest tells it from others of the same host.
export function ClientAddress(props: { readonly describedAt: URL }) {
  const { host, rest } = addressOf(props.describedAt);
  return (
    <>
      <strong>{host}</strong>
      <small>{rest}</small>
    </>
  );
}
