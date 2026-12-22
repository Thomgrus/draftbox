import { randomUUID } from "node:crypto";
import { createServer } from "node:https";
import tls from "node:tls";
import Provider from "oidc-provider";
import { generate } from "selfsigned";
import { freePort } from "../../run-resources.ts";

export const CLIENT = { id: "draftbox", secret: "draftbox-secret" };
export const BACK = "https://draftbox.example/sign-in/callback";

type Account = { readonly email?: string; readonly verified?: boolean };

// A certificate for this machine that this process, and no other, trusts.
const certificate = generate([{ name: "commonName", value: "127.0.0.1" }], {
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
  const server = createServer(await certificate, provider.callback());
  await new Promise<void>((resolve) => {
    server.listen(port, "127.0.0.1", resolve);
  });

  // Walks the provider's pages as a browser would, from url until it is
  // sent back to the application. Answers each page with fill.
  async function walk(
    url: string,
    fill: (page: string) => { to: string; form?: Record<string, string> },
  ): Promise<string> {
    const cookies = new Map<string, string>();
    let at = url;
    let form: Record<string, string> | undefined;
    while (at.startsWith(issuer)) {
      const response = await fetch(at, {
        method: form === undefined ? "GET" : "POST",
        redirect: "manual",
        headers: {
          cookie: [...cookies].map((pair) => pair.join("=")).join("; "),
        },
        ...(form === undefined ? {} : { body: new URLSearchParams(form) }),
      });
      for (const cookie of response.headers.getSetCookie()) {
        const [name = "", value = ""] = cookie
          .split(";", 1)
          .join("")
          .split("=");
        cookies.set(name, value);
      }
      const next = response.headers.get("location");
      const step = next === null ? fill(await response.text()) : { to: next };
      form = step.form;
      at = new URL(step.to, at).href;
    }
    return at;
  }

  const actionOf = (page: string) => / action="([^"]+)"/.exec(page)?.[1] ?? "";
  const promptOf = (page: string) =>
    /name="prompt" value="([^"]+)"/.exec(page)?.[1] ?? "";

  return {
    issuer,
    prove(url: string, as: Account) {
      const id = randomUUID();
      accounts.set(id, { verified: true, ...as });
      return walk(url, (page) => ({
        to: actionOf(page),
        form: { prompt: promptOf(page), login: id, password: "any" },
      }));
    },
    decline(url: string) {
      return walk(url, (page) => ({
        to: /href="([^"]+\/abort)"/.exec(page)?.[1] ?? "",
      }));
    },
    stop: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
