import { once } from "node:events";
import { createServer } from "node:https";
import Provider from "oidc-provider";

// What the provider tells of someone, if it tells.
export type Account = { readonly email?: string; readonly verified?: boolean };

// Starts an OpenID Connect provider on this machine, with one client. Who
// an id stands for is whoever account says. Never for more than this
// machine: it has no accounts of its own and asks for no proof.
export async function startProvider(at: {
  readonly port: number;
  // The name it goes by among the containers of a test, which it then
  // answers from outside its own. Without one, it is at 127.0.0.1 alone.
  readonly name?: string;
  // The key and the certificate it answers with.
  readonly tls: { readonly key: string; readonly cert: string };
  readonly client: { readonly id: string; readonly secret: string };
  // Where it sends a browser back.
  readonly redirectUri: string;
  readonly account: (id: string) => Account | undefined;
  // What gets each request before the provider does, if anything.
  readonly first?: Parameters<Provider["use"]>[0];
}): Promise<{ readonly issuer: string; readonly stop: () => Promise<void> }> {
  const issuer = `https://${at.name ?? "127.0.0.1"}:${at.port}`;
  const provider = new Provider(issuer, {
    clients: [
      {
        client_id: at.client.id,
        client_secret: at.client.secret,
        redirect_uris: [at.redirectUri],
        grant_types: ["authorization_code"],
        response_types: ["code"],
      },
    ],
    claims: { openid: ["sub"], email: ["email", "email_verified"] },
    // Like Google, tells the address in the ID token itself.
    conformIdTokenClaims: false,
    async findAccount(_context, id) {
      const account = at.account(id);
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
  if (at.first !== undefined) provider.use(at.first);
  // Its own pages have no choice of an account. Here that is the page where
  // someone says who they are, asked of who it knows too.
  provider.use((context, next) => {
    const { prompt } = context.query;
    if (prompt === "select_account") {
      context.query = { ...context.query, prompt: "login" };
    }
    return next();
  });
  const server = createServer(at.tls, provider.callback());
  server.listen(at.port, at.name === undefined ? "127.0.0.1" : "0.0.0.0");
  await once(server, "listening");
  return {
    issuer,
    stop: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
