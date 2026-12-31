import { generateKeyPair } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Http2ServerRequest, Http2ServerResponse } from "node:http2";
import { BlockList, SocketAddress } from "node:net";
import { promisify } from "node:util";
import Provider, {
  type Adapter,
  type Configuration,
  errors,
  type InteractionResults,
  interactionPolicy,
  type KoaContextWithOIDC,
} from "oidc-provider";
import { z } from "zod";
import type { SecurityJournal } from "../../application/ports/driven.ts";
import {
  AGENT_SCOPES,
  type AgentScope,
  type ClientId,
  type ClientName,
  clientNameOf,
  connecting,
  parseClientId,
} from "../../domain/agent.ts";
import type { Email } from "../../domain/email.ts";
import { LIMITS } from "../../domain/limits.ts";
import { UsedAgain } from "./used-again.ts";

// What Node made of a request, and what it gives to answer it: the
// authorization server reads the one and answers on the other by itself.
type Exchange = {
  readonly incoming: IncomingMessage | Http2ServerRequest;
  readonly outgoing: ServerResponse | Http2ServerResponse;
};

// Where the authorization server answers, where it sends a browser and what
// its tokens are for, each a path under the origin.
export type AuthorizationPaths = {
  // Where the server tells what it is and where it answers. The library
  // answers there for a server named by an origin, whatever this says.
  readonly metadata: string;
  // Where a client sends the browser of the person it asks to act for.
  readonly authorization: string;
  // Where a client exchanges a code or a refresh token for tokens.
  readonly token: string;
  // Where the person is asked about the request the server knows by uid.
  readonly asking: (uid: string) => string;
  // Where a browser is told that its request cannot go on.
  readonly failed: string;
  // The one resource that a token opens.
  readonly resource: string;
};

// A request to act for someone that waits, on the browser that began it,
// for whoever is signed in there.
export type Pending =
  | {
      // Nothing to ask them.
      readonly asks: false;
      // Who gets the answer that they gave before they signed out, or
      // undefined when they did not do both.
      readonly answers: Redirect | undefined;
      // Goes on, and resolves to where the browser does.
      readonly goOn: () => Promise<string>;
    }
  | {
      readonly asks: true;
      readonly redirect: Redirect;
      // What to ask them, or undefined when the document of the client
      // cannot be read any more: the request cannot go on.
      readonly question: () => Promise<Question | undefined>;
      // Each resolves to where the browser goes on, at the application.
      readonly allow: () => Promise<string>;
      readonly refuse: () => Promise<string>;
    };

// Who gets the answer.
type Redirect = {
  // A host or, for an address that no host is asked at, the scheme that an
  // application answers to.
  readonly to: string;
  // What answers there when that is on the computer of the browser: a
  // program that listens, or an application that the browser has it open.
  readonly local: "listener" | "application" | undefined;
};

type Question = {
  readonly client: {
    // What the client calls itself, in the document its id is the address
    // of: nothing vouches for it.
    readonly name: ClientName | undefined;
    // That address.
    readonly describedAt: URL;
  };
  // What the consent would give.
  readonly scopes: readonly AgentScope[];
};

// What an access token was given for, in the words of the server.
type GivenToken = {
  readonly person: string;
  readonly client: string;
  // What the server knows the grant it was made from by.
  readonly grant: string;
  readonly scopes: readonly string[];
  // The address of the one resource it opens.
  readonly audience: string;
  // In seconds since the epoch.
  readonly expiresAt: number;
};

// What the library has read by the time it asks for these: the params of
// the request that waits for a consent, the client of a request it took,
// what it gives a grant for, the grant of a token it makes, and an access
// token it finds. Read here as what is told at a boundary, so that a library
// that would no longer do so is found out.
const Asked = z.object({
  client_id: z.string(),
  redirect_uri: z.string(),
  scope: z.string(),
});
const Described = z.object({
  clientName: z.string().optional().transform(clientNameOf),
});
const Known = z.object({
  clientId: z
    .string()
    .transform(parseClientId)
    .pipe(z.object({ ok: z.literal(true), value: z.custom<ClientId>() }))
    .transform(({ value }) => value),
});
const Allowed = z.object({
  account: z.object({ accountId: z.string() }),
  client: Described.extend(Known.shape),
  params: z.object({ scope: z.string() }),
});
const Lasting = z.object({ exp: z.number(), remainingTTL: z.number() });
const Given = z.object({
  accountId: z.string(),
  clientId: z.string(),
  grantId: z.string(),
  scope: z.string(),
  aud: z.string(),
  exp: z.number(),
});

// The addresses that a computer reaches itself at, with those of no host in
// particular, which many systems take for it.
const LOOPBACKS = new BlockList();
LOOPBACKS.addSubnet("127.0.0.0", 8);
LOOPBACKS.addAddress("0.0.0.0");
LOOPBACKS.addAddress("::1", "ipv6");
LOOPBACKS.addAddress("::", "ipv6");

// Whether a host, as a URL spells it, is the computer that asks for it.
function isLoopback(host: string): boolean {
  const address = SocketAddress.parse(host);
  return address === undefined
    ? /(^|\.)localhost\.?$/.test(host)
    : LOOPBACKS.check(address);
}

// Who gets an answer that is sent to an address.
function receiver(address: string): Redirect {
  const { protocol, host, hostname } = new URL(address);
  // An address of another scheme is opened by an application that the
  // computer has for it, whatever the rest of the address says.
  return ["https:", "http:"].includes(protocol)
    ? { to: host, local: isLoopback(hostname) ? "listener" : undefined }
    : { to: protocol, local: "application" };
}

const seconds = (milliseconds: number) => milliseconds / 1000;

// How long a token is known, by its age at most: none outlives its grant.
const withinGrant =
  (age: number) =>
  (ctx: KoaContextWithOIDC, token: { exp?: number | undefined }) => {
    const { exp, remainingTTL } = Lasting.parse(ctx.oidc.entities.Grant);
    const lasts = Math.min(age, remainingTTL);
    // The grant ended since the library read it.
    if (lasts <= 0) throw new errors.InvalidGrant();
    // Said too, or the library counts from a clock it reads again, which
    // may have moved on by a second.
    token.exp = exp - remainingTTL + lasts;
    return lasts;
  };

// The key that the library asks for, to sign the ID tokens of an OpenID
// provider. None is made here, and no token, code or cookie is signed, so
// the key is drawn once in the life of a process, never leaves it and needs
// no keeping: without one, the library would take a key that everyone can
// read in its sources. Of the kind that a client is taken to expect
// unless its document says otherwise, or the library refuses the client.
async function drawKey() {
  const { privateKey } = await promisify(generateKeyPair)("rsa", {
    modulusLength: 2048,
  });
  return privateKey.export({ format: "jwk" });
}
let drawn: ReturnType<typeof drawKey> | undefined;
function unusedKey() {
  drawn ??= drawKey();
  return drawn;
}

// What the discovery document tells of, among what the library writes
// there: what a client needs to ask for a code and for tokens. The rest
// describes an OpenID provider, which this server is not.
const TOLD = [
  "issuer",
  "authorization_endpoint",
  "token_endpoint",
  "response_types_supported",
  "grant_types_supported",
  "token_endpoint_auth_methods_supported",
  "code_challenge_methods_supported",
  "authorization_response_iss_parameter_supported",
  "client_id_metadata_document_supported",
] as const;

// The authorization server went wrong while it answered: its name for
// what was thrown and where that was, without what it said, which may be
// a value of the request.
export class AuthorizationServerFailure extends Error {
  constructor(thrown: Error) {
    super(thrown.name);
    // The lines of the calls come after its message, which may have some
    // that look like theirs. One that was changed since they were written
    // is not found there, as a rule: nothing tells where they begin, and
    // none is kept. One that was cut short still is, and the lines that were
    // cut are kept with the calls. An empty message is found anywhere, and
    // may be one that was changed.
    const { message } = thrown;
    const [, ...after] = `${thrown.stack}`.split(message);
    const calls = after
      .join(message)
      .split("\n")
      .filter((line) => message !== "" && line.startsWith("    at "));
    this.stack = [`AuthorizationServerFailure: ${thrown.name}`, ...calls].join(
      "\n",
    );
  }
}

// The library keeps its reading of a document to public addresses with a
// dispatcher of its own and, when the process has it make none, reads on
// without. No document is read then, and no agent connects.
export class Unguarded extends Error {
  constructor() {
    super(
      "no document of an agent is read: requests of this process go through " +
        "a dispatcher that is not the one of Node, as NODE_USE_ENV_PROXY has it",
    );
  }
}

// Told once in the life of a process, in which nothing changes it: anyone
// can make the library try, twice for each request.
let unguardedTold = false;

// What stops a request on a browser where nobody is signed in: the name of
// it for the library, and what a client that asks for no page is told.
const SIGNED_OUT = "the person is not signed in at the application";

// What the library stops a request for until it is told who is there:
// that, and a client that asks for the person to sign in.
const WHO_IS_THERE = [SIGNED_OUT, "login"];

// What the server keeps in a browser, under names that a browser takes over
// an encrypted connection alone and, for the first, from this host alone.
// The two others are each for one path, which a browser refuses under such
// a name: a host next to this one can plant them. They hold the uid of a
// request and no proof of who anyone is, so that does no more than a link
// to this server does: whoever is signed in at the application is asked,
// and an answer that someone gave on another browser is worth nothing here,
// for want of the session it was given in.
const COOKIES = {
  session: "__Host-authorization-session",
  interaction: "__Secure-authorization-question",
  resume: "__Secure-authorization-resumed",
};

// The authorization server that gives an agent tokens for one resource:
// oidc-provider, set up as a server of OAuth 2 alone. A client is known by
// the address of the document that describes it, proves with PKCE that it
// began the request it ends, and holds no secret. The person is asked each
// time, as who is signed in at the application when asked: what the
// library remembers of a browser decides nothing.
export async function authorizationServer(deps: {
  // Where the application answers: what the server names itself.
  readonly origin: string;
  readonly paths: AuthorizationPaths;
  readonly storage: (kind: string) => Adapter;
  // What the library is to leave out, for the storage to hold all it
  // stores.
  readonly features: Configuration["features"];
  // Who the cookies of a request show is signed in at the application,
  // as its Cookie header spells them.
  readonly signedIn: (
    cookies: string | undefined,
  ) => Promise<Email | undefined>;
  // Told of what goes wrong while the server answers. Never throws.
  readonly report: (error: unknown) => void;
  // Told of the agents that get a grant, and of what is used twice.
  readonly journal: SecurityJournal;
}): Promise<{
  // Answers a request at one of its own addresses.
  readonly answer: (exchange: Exchange) => Promise<void>;
  // The request that the browser of the exchange began and the server
  // knows by uid, for the person signed in there, or undefined when it
  // began none such that still waits, or when it was put to someone else.
  readonly pending: (
    exchange: Exchange,
    uid: string,
    person: Email,
  ) => Promise<Pending | undefined>;
  // What an access token was given for, by the token itself, or undefined
  // when none that still stands goes by it. The storage keeps no token
  // without its grant, and none is made to outlive it: one that is found
  // belongs to a grant that lives.
  readonly given: (token: string) => Promise<GivenToken | undefined>;
}> {
  const { origin, paths } = deps;
  const { protocol, host } = new URL(origin);
  const resource = `${origin}${paths.resource}`;

  const signedInAt = (request: Exchange["incoming"]) =>
    deps.signedIn(request.headers.cookie);

  // Before anything else, the page is to tell who is there: findAccount
  // knows no one but who is signed in at the application.
  const policy = interactionPolicy.base();
  const signedOut = new interactionPolicy.Check(
    SIGNED_OUT,
    SIGNED_OUT,
    (ctx) => ctx.oidc.account === undefined,
  );
  policy.unshift(new interactionPolicy.Prompt({ name: SIGNED_OUT }, signedOut));

  const provider = new Provider(origin, {
    adapter: deps.storage,
    clients: [],
    jwks: { keys: [await unusedKey()] },
    // No scope of the library's own, openid first: no ID token is made.
    scopes: new Set(),
    claims: {},
    features: {
      ...deps.features,
      devInteractions: { enabled: false },
      rpInitiatedLogout: { enabled: false },
      userinfo: { enabled: false },
      clientIdMetadataDocument: {
        enabled: true,
        ack: "draft-03",
        // The library takes any spelling of an address. The document of one
        // that the application could not name an agent by is not read, and
        // nobody is asked about it.
        allowFetch: (_, id) => parseClientId(id).ok,
      },
      resourceIndicators: {
        enabled: true,
        defaultResource: () => resource,
        getResourceServerInfo(_, indicator) {
          if (indicator !== resource) throw new errors.InvalidTarget();
          return {
            scope: AGENT_SCOPES.join(" "),
            accessTokenFormat: "opaque",
          };
        },
      },
    },
    cookies: { names: COOKIES },
    async fetch(address, options = {}) {
      if (options.dispatcher === undefined) {
        // The library takes whatever is thrown here for a document that
        // could not be read, which is the fault of whoever publishes it.
        const unguarded = new Unguarded();
        if (!unguardedTold) deps.report(unguarded);
        unguardedTold = true;
        throw unguarded;
      }
      return fetch(address, options);
    },
    // A document may tell the scopes that its client ever asks for, among
    // them some of other servers, for which the library would refuse it.
    // What a client gets comes from its request alone.
    extraClientMetadata: {
      properties: ["scope"],
      validator(_ctx, key, _value, metadata) {
        delete metadata[key];
      },
    },
    // Of a client that proves nothing of who it is, the library insists that
    // it proves with PKCE that it began the request.
    clientAuthMethods: ["none"],
    // The library has a client ask for scopes that it does not know, and
    // goes on. From here on a request is for what a consent gives: the
    // rest is left out, as OAuth has it (RFC 6749, section 3.3), openid
    // too, whose ID token nothing here makes. What the client was given,
    // it is told with its tokens.
    extraParams: {
      scope(ctx: KoaContextWithOIDC, asked: string | undefined) {
        const scopes = connecting(asked);
        if (scopes.length === 0) {
          throw new errors.CustomOIDCProviderError(
            "invalid_scope",
            "none of the scopes asked for can be given",
          );
        }
        Object.assign(ctx.oidc.params ?? {}, { scope: scopes.join(" ") });
      },
    },
    // No page of another origin reads what the token endpoint answers.
    clientBasedCORS: () => false,
    responseTypes: ["code"],
    routes: { authorization: paths.authorization, token: paths.token },
    interactions: {
      policy,
      url: (_, interaction) => paths.asking(interaction.uid),
    },
    // At the authorization endpoint, an account is who is signed in at the
    // application when the browser asks, and again when it comes back for
    // the code: what the library remembers of the browser is no proof of
    // who uses it now. A code or a token stands for the person by itself,
    // whether they are still signed in or not.
    async findAccount(ctx, id, token) {
      if (token === undefined && (await signedInAt(ctx.req)) !== id) {
        return undefined;
      }
      // The library insists on the claims of an ID token, and makes none.
      return { accountId: id, claims: () => ({ sub: id }) };
    },
    // A grant is made of the answer that this request got on its page, in
    // the request that gives its code, and nothing is given for a consent
    // of another time.
    async loadExistingGrant({ oidc }) {
      if (oidc.result?.consent === undefined) return undefined;
      const { account, client, params } = Allowed.parse(oidc);
      const grant = new Grant({ ...account, ...client });
      grant.addResourceScope(resource, params.scope);
      await grant.save();
      deps.journal.record({
        kind: "agent-allowed",
        client: client.clientId,
        scopes: connecting(params.scope),
      });
      return grant;
    },
    ttl: {
      Interaction: seconds(LIMITS.authorizationTime),
      // What the library remembers of a browser serves one request, from
      // the page that tells it who is there to the code.
      Session: seconds(LIMITS.authorizationTime),
      AuthorizationCode: seconds(LIMITS.authorizationCodeTime),
      AccessToken: withinGrant(seconds(LIMITS.accessTokenAge)),
      Grant: seconds(LIMITS.agentGrantAge),
      // Known for as long as its grant lives, the first and those that
      // replace it alike.
      RefreshToken: withinGrant(Number.POSITIVE_INFINITY),
    },
    rotateRefreshToken: true,
    issueRefreshToken: (_, client) => client.grantTypeAllowed("refresh_token"),
    // The tokens of an agent live as long as its grant, whatever becomes
    // of the browser that the person approved it on.
    expiresWithSession: () => false,
    // Asked by what would rather have a page than JSON. The token endpoint
    // answers a client, which reads JSON whatever it says it takes. A
    // browser that cannot be sent back to the client is told so by a page
    // of the application, which names nothing of the request.
    renderError(ctx, told) {
      if (ctx.path === paths.token) {
        ctx.body = told;
        return;
      }
      ctx.redirect(paths.failed);
      ctx.status = 303;
    },
  });
  // A grant that also keeps the name its client went by when the person
  // allowed it, under the name of the class that the library knows grants
  // by: a client may change its document whenever it wants.
  class Grant extends provider.Grant {
    static override readonly IN_PAYLOAD = [
      ...provider.Grant.IN_PAYLOAD,
      "clientName",
    ];
  }

  // The address a request is taken to have come at is the one the
  // application answers at, whatever stands in front of it says: the
  // library reads it in these two headers, which are set here.
  provider.proxy = true;
  // What is kept in a browser is always said to be for an encrypted
  // connection, as the application says of its own cookies. The library
  // would not say so where this computer talks to itself in the clear, and
  // a browser takes nothing under those names then.
  Object.defineProperty(provider.request, "secure", { value: true });

  // What the library answers with an error of its own, and what escapes it,
  // which it would write on the console.
  provider.on("server_error", (_, error) => {
    deps.report(new AuthorizationServerFailure(error));
  });
  provider.onerror = (error) => {
    deps.report(new AuthorizationServerFailure(error));
  };

  // A code or a refresh token that was used came back: the library read it
  // used and ended its grant, which it does for nothing else here, or the
  // storage found it used when it was to use it up.
  function reused({ oidc }: KoaContextWithOIDC) {
    const { clientId } = Known.parse(oidc.client);
    deps.journal.record({ kind: "agent-token-reused", client: clientId });
  }
  provider.on("grant.revoked", reused);
  provider.on("grant.error", (ctx, error) => {
    if (error instanceof UsedAgain) reused(ctx);
  });

  provider.use(async (ctx, next) => {
    // The library does not go from one person to another within what it
    // remembers of a browser: it is made to forget anyone but who is signed
    // in. When nobody is, a request that goes on waits for the person it
    // was put to, and one that begins is for whoever signs in.
    const person = await signedInAt(ctx.req);
    const remembered = await provider.Session.get(ctx);
    const begins = ctx.path === paths.authorization;
    if (remembered.accountId !== person && (begins || person !== undefined)) {
      await remembered.destroy();
    }
    await next();
    // The library has no option to leave out what it writes there.
    if (ctx.path === paths.metadata) {
      const written = z.record(z.string(), z.unknown()).parse(ctx.body);
      ctx.body = {
        ...Object.fromEntries(TOLD.map((name) => [name, written[name]])),
        scopes_supported: AGENT_SCOPES,
        // The library also answers in a form that a script sends, which
        // the headers of the application let no page run: a client that
        // asks for it against what is told here leaves the person on an
        // empty page.
        response_modes_supported: ["query"],
      };
    }
  });

  const callback = provider.callback();

  // The request in progress that the browser of an exchange began, or
  // undefined when it began none that still waits.
  async function interaction({ incoming, outgoing }: Exchange) {
    try {
      return await provider.interactionDetails(incoming, outgoing);
    } catch (error) {
      if (error instanceof errors.SessionNotFound) return undefined;
      throw error;
    }
  }

  // What the document of a client says, or undefined when it cannot be
  // read: the library remembers one it read for a time only, and whoever
  // publishes it may have changed it or be out of reach.
  async function described(id: string) {
    try {
      return Described.parse(await provider.Client.find(id));
    } catch (error) {
      if (error instanceof errors.InvalidClient) return undefined;
      throw error;
    }
  }

  return {
    async answer({ incoming, outgoing }) {
      incoming.headers["x-forwarded-proto"] = protocol.slice(0, -1);
      incoming.headers["x-forwarded-host"] = host;
      await callback(incoming, outgoing);
    },

    async pending(exchange, uid, person) {
      const found = await interaction(exchange);
      if (found?.uid !== uid) return undefined;
      const known = found.session?.accountId;
      if (known !== undefined && known !== person) return undefined;

      const { incoming, outgoing } = exchange;
      const resolve = (result: InteractionResults) =>
        provider.interactionResult(incoming, outgoing, result);
      const asked = Asked.parse(found.params);
      const redirect = receiver(asked.redirect_uri);
      const { name } = found.prompt;
      if (WHO_IS_THERE.includes(name)) {
        const login = { accountId: person };
        // The library also comes back here, with nobody signed out, after
        // the answer to a client that asks for the person to sign in.
        const since = name === SIGNED_OUT && found.lastSubmission?.consent;
        return {
          asks: false,
          answers: since ? redirect : undefined,
          goOn: () => resolve({ login }),
        };
      }
      // An answer carries no sign-in of before: the library would take it
      // for who is there when the browser comes back for the code, and
      // refuse the client outright, where whoever signed out since is to
      // be sent to sign in again.
      const answer = (result: InteractionResults) =>
        provider.interactionResult(incoming, outgoing, result, {
          mergeWithLastSubmission: false,
        });

      return {
        asks: true,
        redirect,
        async question() {
          const client = await described(asked.client_id);
          return (
            client && {
              client: {
                name: client.clientName,
                describedAt: new URL(asked.client_id),
              },
              scopes: connecting(asked.scope),
            }
          );
        },
        allow: () => answer({ consent: {} }),
        refuse: () => answer({ error: "access_denied" }),
      };
    },

    async given(value) {
      const token = await provider.AccessToken.find(value);
      if (token === undefined) return undefined;
      const { accountId, clientId, grantId, scope, aud, exp } =
        Given.parse(token);
      return {
        person: accountId,
        client: clientId,
        grant: grantId,
        scopes: scope.split(" "),
        audience: aud,
        expiresAt: exp,
      };
    },
  };
}
