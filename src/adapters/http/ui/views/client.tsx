// What the pages tell of a client that acts, or would act, for someone:
// where it is described, and what it can do.
import type { AgentScope } from "../../../../domain/agent.ts";
import type { Space } from "../../../../domain/space.ts";
import {
  agentNeverShares,
  agentNeverTells,
  agentPublishes,
  agentPublishesInOwned,
  agentPublishesNothing,
  agentReads,
  agentReadsShared,
  type Message,
} from "../messages.ts";
import type { Language } from "../preferences.ts";

// What someone may do with spaces, which a client that acts for them does
// no more than.
export type Rights = {
  readonly mayCreate: boolean;
  readonly owned: readonly Space[];
};

function standingOf({ mayCreate, owned }: Rights) {
  if (mayCreate) return "creates";
  return owned.length > 0 ? "owns" : "neither";
}

// What each scope lets a client do for someone, in plain words. Not for
// other files to read: what a client can do is told from the rights of the
// person, and Can asks for them.
const DOES = {
  read: {
    creates: agentReads,
    owns: agentReads,
    neither: agentReadsShared,
  },
  publish: {
    creates: agentPublishes,
    owns: agentPublishesInOwned,
    neither: agentPublishesNothing,
  },
} satisfies Record<AgentScope, Record<ReturnType<typeof standingOf>, Message>>;

// What a client that holds scopes can do for someone who has rights.
export function Can(props: {
  readonly language: Language;
  readonly scopes: readonly AgentScope[];
  readonly rights: Rights;
}) {
  const standing = standingOf(props.rights);
  return (
    <ul class="can">
      {props.scopes.map((scope) => (
        <li>{DOES[scope][standing][props.language]}</li>
      ))}
    </ul>
  );
}

// What no client can do for anyone.
export function Cannot(props: { readonly language: Language }) {
  return (
    <ul class="cannot">
      <li>{agentNeverShares[props.language]}</li>
      <li>{agentNeverTells[props.language]}</li>
    </ul>
  );
}

// The address of the document that describes a client, which is its id: two
// clients never share it, whatever they call themselves. The scheme is
// always the same, and left out.
export function addressOf({ host, pathname, search }: URL) {
  return { host, rest: `${pathname}${search}` };
}

// How much one address shares with all of others from its start, up to the
// word that is not the same in each.
function sharedStart(first: string, others: readonly string[]) {
  const same = [...first].findIndex((character, at) =>
    others.some((other) => other[at] !== character),
  );
  const shared = same === -1 ? first : first.slice(0, same);
  return shared.replace(/[^/?&=]*$/, "");
}

// That address, its host first to see: whoever holds the host answers for
// the client, and the rest tells it from others of the same host. beside is
// the rest of the addresses it is to be told from, if any: what it does not
// share with them is as plain to see as the host.
export function ClientAddress(props: {
  readonly describedAt: URL;
  readonly beside?: readonly string[];
}) {
  const { beside = [] } = props;
  const { host, rest } = addressOf(props.describedAt);
  const shared = beside.length === 0 ? rest : sharedStart(rest, beside);
  const own = rest.slice(shared.length);
  return (
    <>
      <strong>{host}</strong>
      <small>{shared}</small>
      {own === "" ? null : <strong>{own}</strong>}
    </>
  );
}
