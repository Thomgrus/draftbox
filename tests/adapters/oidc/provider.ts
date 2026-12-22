import { randomUUID } from "node:crypto";
import { createServer } from "node:https";
import tls from "node:tls";
import Provider from "oidc-provider";
import { generate } from "selfsigned";
import { freePort } from "../../run-resources.ts";

export const CLIENT = { id: "draftbox", secret: "draftbox-secret" };
export const BACK = "https://draftbox.example/sign-in/callback";

type Account = { readonly email?: string; readonly verified?: boolean };

let trusted: Promise<{ key: string; cert: string }> | undefined;

// A certificate for this machine that this process, and no other, trusts.
function certificate() {
  trusted ??= generate([{ name: "commonName", value: "127.0.0.1" }], {
    keySize: 2048,
    extensions: [
      { name: "subjectAltName", altNames: [{ type: 7, ip: "127.0.0.1" }] },
    ],
  }).then((made) => {
    tls.setDefaultCACertificates([
      ...tls.getCACertificates("default"),
      made.cert,
    ]);
    return { key: made.private, cert: made.cert };
  });
  return trusted;
}

// An OpenID Connect provider on this machine, with the browser's side of
// it: who signs in is whoever the test says.
export async function startProvider() {
  const port = await freePort();
  const issuer = `https://127.0.0.1:${port}`;
  const accounts = new Map<string, Account>();
  const provider = new Provider(issuer, {
    clients: [
      {
        client_id: CLIENT.id,
        client_secret: CLIENT.secret,
        redirect_uris: [BACK],
        grant_types: ["authorization_code"],
        response_types: ["code"],
      },
    ],
    claims: { openid: ["sub"], email: ["email", "email_verified"] },
    // Like Google, tells the address in the ID token itself.
    conformIdTokenClaims: false,
    async findAccount(_context, id) {
      const account = accounts.get(id);
      return {
        accountId: id,
        claims: async () => ({
          sub: id,
          email: account?.email,
          email_verified: account?.verified,
        }),
      };
    },
  });
  // What the provider answers in place of redeeming a code, if anything.
  let instead: { status: number; body?: unknown } | undefined;
  provider.use(async (context, next) => {
    if (instead === undefined || context.path !== "/token") return next();
    context.status = instead.status;
    context.body = instead.body;
  });
  const server = createServer(await certificate(), provider.callback());
  await new Promise<void>((resolve) => {
    server.listen(port, "127.0.0.1", resolve);
  });

  // Walks the provider's pages as a browser would, from url until it is
  // sent back to the application, and gives what it comes back with.
  // Answers each page with fill.
  async function walk(
    url: string,
    fill: (page: string) => { to: string; form?: Record<string, string> },
  ): Promise<URLSearchParams> {
    const cookies = new Map<string, string>();
    let at = url;
    let form: Record<string, string> | undefined;
    for (let steps = 0; at.startsWith(issuer); steps += 1) {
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
    if (!at.startsWith(`${BACK}?`)) throw new Error(`sent back to ${at}`);
    return new URL(at).searchParams;
  }

  // What pattern captures in a page of the provider.
  function found(page: string, pattern: RegExp): string {
    const [, captured] = pattern.exec(page) ?? [];
    if (captured === undefined) throw new Error(`no ${pattern} in ${page}`);
    return captured;
  }

  return {
    issuer,
    prove(url: string, as: Account) {
      const id = randomUUID();
      accounts.set(id, { verified: true, ...as });
      return walk(url, (page) => ({
        to: found(page, / action="([^"]+)"/),
        form: {
          prompt: found(page, /name="prompt" value="([^"]+)"/),
          login: id,
          password: "any",
        },
      }));
    },
    decline(url: string) {
      return walk(url, (page) => ({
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
    stop: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
