// What the pages tell of a client that acts, or would act, for someone:
// where it is described, and what it can do.
import type { AgentScope, ClientName } from "../../../../domain/agent.ts";
import type { Standing } from "../../../../domain/space.ts";
import {
  agentName,
  agentNameUnchecked,
  agentNeverShares,
  agentNeverSharesPublic,
  agentNeverTells,
  agentNoName,
  agentProposes,
  agentProposesNothing,
  agentPublishes,
  agentPublishesInOwned,
  agentPublishesNothing,
  agentReads,
  agentReadsShared,
  type Message,
} from "../messages.ts";
import type { Language } from "../preferences.ts";

// What each scope lets a client do for someone, in plain words. Not for
// other files to read: a client does no more than the person may, and Can asks
// for what that is.
const DOES = {
  read: {
    creator: [agentReads],
    owner: [agentReads],
    neither: [agentReadsShared],
  },
  publish: {
    creator: [agentPublishes, agentProposes],
    owner: [agentPublishesInOwned, agentProposes],
    neither: [agentPublishesNothing, agentProposesNothing],
  },
} satisfies Record<AgentScope, Record<Standing, readonly Message[]>>;

// What a client that holds scopes can do for someone of that standing.
export function Can(props: {
  readonly language: Language;
  readonly scopes: readonly AgentScope[];
  readonly standing: Standing;
}) {
  return (
    <ul class="can">
      {props.scopes
        .flatMap((scope) => DOES[scope][props.standing])
        .map((does) => (
          <li>{does[props.language]}</li>
        ))}
    </ul>
  );
}

// What no client can do for anyone.
export function Cannot(props: {
  readonly language: Language;
  // Whether a prototype may be public here.
  readonly publicLinks: boolean;
}) {
  const shares = props.publicLinks ? agentNeverSharesPublic : agentNeverShares;
  return (
    <ul class="cannot">
      <li>{shares[props.language]}</li>
      <li>{agentNeverTells[props.language]}</li>
    </ul>
  );
}

// What a client calls itself, as facts of a list, for who is asked something
// by it: nothing vouches for that.
export function CallsItself(props: {
  readonly language: Language;
  readonly name: ClientName | undefined;
}) {
  const { language, name } = props;
  return (
    <>
      <dt>{agentName[language]}</dt>
      {name === undefined ? (
        <dd class="unnamed">{agentNoName[language]}</dd>
      ) : (
        <dd>
          {/* Whatever direction its characters ask for stays in it. */}
          <bdi>{name}</bdi>
          <small>{agentNameUnchecked[language]}</small>
        </dd>
      )}
    </>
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
// share with them is marked, and not as the host is, for the client chooses
// it.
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
      {own === "" ? null : <mark>{own}</mark>}
    </>
  );
}
