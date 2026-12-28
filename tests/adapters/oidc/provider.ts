import { randomUUID } from "node:crypto";
import tls from "node:tls";
import { generate } from "selfsigned";
import {
  type Account,
  startProvider as start,
} from "../../../dev/services/provider.ts";
import { freePort } from "../../run-resources.ts";

export const CLIENT = { id: "draftbox", secret: "draftbox-secret" };
export const BACK = "https://draftbox.example/sign-in/callback";

// A certificate for names, which stand for this machine, that this process
// trusts, and no other unless it is told to.
export async function certificateFor(
  names: ({ type: 2; value: string } | { type: 7; ip: string })[],
) {
  const made = await generate([{ name: "commonName", value: "draftbox" }], {
    keySize: 2048,
    extensions: [{ name: "subjectAltName", altNames: names }],
  });
  tls.setDefaultCACertificates([
    ...tls.getCACertificates("default"),
    made.cert,
  ]);
  return { key: made.private, cert: made.cert };
}

let trusted: ReturnType<typeof certificateFor> | undefined;

// The one certificate of this process for the address of this machine.
export function certificate() {
  trusted ??= certificateFor([{ type: 7, ip: "127.0.0.1" }]);
  return trusted;
}

// Walks the pages of the provider that goes by issuer as a browser would,
// from url until it is sent back to an address of the application, and
// gives what it comes back with. Answers each page with fill.
async function walk(
  provider: { readonly issuer: string; readonly back: string },
  url: string,
  fill: (page: string) => { to: string; form?: Record<string, string> },
): Promise<URLSearchParams> {
  const cookies = new Map<string, string>();
  let at = url;
  let form: Record<string, string> | undefined;
  for (let steps = 0; at.startsWith(provider.issuer); steps += 1) {
    if (steps === 12) throw new Error(`still at the provider: ${at}`);
    const response = await fetch(at, {
      method: form === undefined ? "GET" : "POST",
      redirect: "manual",
      headers: {
        cookie: [...cookies].map((pair) => pair.join("=")).join("; "),
      },
      ...(form === undefined ? {} : { body: new URLSearchParams(form) }),
    });
    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(";", 1).join("");
      const cut = pair.indexOf("=");
      cookies.set(pair.slice(0, cut), pair.slice(cut + 1));
    }
    const next = response.headers.get("location");
    const step = next === null ? fill(await response.text()) : { to: next };
    form = step.form;
    at = new URL(step.to, at).href;
  }
  if (!at.startsWith(`${provider.back}?`)) throw new Error(`sent to ${at}`);
  return new URL(at).searchParams;
}

// What pattern captures in a page of the provider.
function found(page: string, pattern: RegExp): string {
  const [, captured] = pattern.exec(page) ?? [];
  if (captured === undefined) throw new Error(`no ${pattern} in ${page}`);
  return captured;
}

// Signs in with a provider of dev/services as login, from url, and gives
// what the browser is sent back with.
export function signInAt(
  provider: { readonly issuer: string; readonly back: string },
  url: string,
  login: string,
): Promise<URLSearchParams> {
  return walk(provider, url, (page) => ({
    to: found(page, / action="([^"]+)"/),
    form: {
      prompt: found(page, /name="prompt" value="([^"]+)"/),
      login,
      password: "any",
    },
  }));
}

// An OpenID Connect provider on this machine, with the browser's side of
// it: who signs in is whoever the test says.
export async function startProvider() {
  const accounts = new Map<string, Account>();
  // What the provider answers in place of redeeming a code, if anything.
  let instead: { status: number; body?: unknown } | undefined;
  // The headers of each request to redeem a code, in the order they came.
  const redeeming: Record<string, unknown>[] = [];
  const { issuer, stop } = await start({
    port: await freePort(),
    tls: await certificate(),
    client: CLIENT,
    redirectUri: BACK,
    account: (id) => accounts.get(id),
    async first(context, next) {
      if (context.path === "/token") redeeming.push({ ...context.headers });
      if (instead === undefined || context.path !== "/token") return next();
      context.status = instead.status;
      context.body = instead.body;
    },
  });

  return {
    issuer,
    redeeming: () => [...redeeming],
    prove(url: string, as: Account) {
      const id = randomUUID();
      accounts.set(id, { verified: true, ...as });
      return signInAt({ issuer, back: BACK }, url, id);
    },
    decline(url: string) {
      return walk({ issuer, back: BACK }, url, (page) => ({
        to: found(page, /href="([^"]+\/abort)"/),
      }));
    },
    // From now on, the provider fails to redeem any code.
    breakDown() {
      instead = { status: 500 };
    },
    // From now on, the provider redeems any code for tokens that tell
    // nothing of who signed in.
    forgetWho() {
      instead = {
        status: 200,
        body: { access_token: "any", token_type: "Bearer" },
      };
    },
    stop,
  };
}
