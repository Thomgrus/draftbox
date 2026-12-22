import { createServer } from "node:net";
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  onTestFinished,
  test,
} from "vitest";
import { oidcIdentityProvider } from "../../../src/adapters/oidc/identity-provider.ts";
import { identityProviderContract } from "../../contracts/identity-provider.ts";
import { freePort } from "../../run-resources.ts";
import { BACK, CLIENT, startProvider } from "./provider.ts";

let world: Awaited<ReturnType<typeof startProvider>>;

beforeAll(async () => {
  world = await startProvider();
});

afterAll(() => world.stop());

// 32 random bytes or a SHA-256, in base64url.
const SECRET = /^[A-Za-z0-9_-]{43}$/;

function settings() {
  return {
    issuer: world.issuer,
    clientId: CLIENT.id,
    clientSecret: CLIENT.secret,
    redirectUri: BACK,
  };
}

describe("OpenID Connect identity provider", () => {
  identityProviderContract(async () => ({
    provider: await oidcIdentityProvider(settings(), 5),
    prove: world.prove,
    decline: world.decline,
  }));

  test("sends the browser to the provider for a code only this sign-in can redeem, and for the address", async () => {
    const provider = await oidcIdentityProvider(settings(), 5);

    const asked = [await provider.begin(), await provider.begin()].map(
      ({ url }) => new URL(url),
    );

    const [first, second] = asked.map(({ searchParams }) =>
      Object.fromEntries(searchParams),
    );
    expect(asked.map(({ origin }) => origin)).toEqual([
      world.issuer,
      world.issuer,
    ]);
    expect(first).toEqual({
      client_id: CLIENT.id,
      response_type: "code",
      redirect_uri: BACK,
      scope: "openid email",
      state: expect.stringMatching(SECRET),
      nonce: expect.stringMatching(SECRET),
      code_challenge: expect.stringMatching(SECRET),
      code_challenge_method: "S256",
    });
    for (const secret of ["state", "nonce", "code_challenge"]) {
      expect(second?.[secret]).not.toBe(first?.[secret]);
    }
  });

  test.each([
    ["its state twice", (back: URLSearchParams) => back.append("state", "x")],
    ["another issuer's name", (back: URLSearchParams) => back.set("iss", BACK)],
    ["no issuer's name", (back: URLSearchParams) => back.delete("iss")],
    ["tokens of its own", (back: URLSearchParams) => back.set("id_token", "x")],
  ])("refuses a proof that came back with %s", async (_, spoil) => {
    const provider = await oidcIdentityProvider(settings(), 5);
    const { url, transaction } = await provider.begin();
    const back = await world.prove(url, { email: "guest@example.com" });

    spoil(back);

    expect(await provider.finish(back, transaction)).toEqual({
      ok: false,
      error: "sign-in-refused",
    });
  });

  test("fails, and refuses no one, when the provider cannot be asked", async () => {
    const other = await startProvider();
    const provider = await oidcIdentityProvider(
      { ...settings(), issuer: other.issuer },
      5,
    );
    const { url, transaction } = await provider.begin();
    const back = await other.prove(url, { email: "guest@example.com" });
    await other.stop();

    await expect(provider.finish(back, transaction)).rejects.toMatchObject({
      name: "TypeError",
      cause: expect.any(Error),
    });
  });

  test("fails, and refuses no one, when the provider does not know the application", async () => {
    const provider = await oidcIdentityProvider(
      { ...settings(), clientSecret: "another-secret" },
      5,
    );
    const { url, transaction } = await provider.begin();
    const back = await world.prove(url, { email: "guest@example.com" });

    await expect(provider.finish(back, transaction)).rejects.toMatchObject({
      error: "invalid_client",
    });
  });

  test("fails to be made when the issuer cannot be asked how it works", async () => {
    const other = await startProvider();
    await other.stop();

    await expect(
      oidcIdentityProvider({ ...settings(), issuer: other.issuer }, 5),
    ).rejects.toMatchObject({ name: "TypeError", cause: expect.any(Error) });
  });

  test("does not wait for the issuer longer than its patience", async () => {
    const silent = createServer((socket) => {
      socket.on("error", () => {});
    });
    const port = await freePort();
    await new Promise<void>((resolve) => {
      silent.listen(port, "127.0.0.1", resolve);
    });
    onTestFinished(() => {
      silent.close();
    });
    const began = Date.now();

    await expect(
      oidcIdentityProvider(
        { ...settings(), issuer: `https://127.0.0.1:${port}` },
        1,
      ),
    ).rejects.toMatchObject({ code: "OAUTH_TIMEOUT" });
    expect(Date.now() - began).toBeLessThan(4000);
  });

  test("does not ask an issuer over a connection that is not encrypted", async () => {
    let asked = 0;
    const plain = createServer((socket) => {
      asked += 1;
      socket.destroy();
    });
    const port = await freePort();
    await new Promise<void>((resolve) => {
      plain.listen(port, "127.0.0.1", resolve);
    });
    onTestFinished(() => {
      plain.close();
    });

    await expect(
      oidcIdentityProvider(
        { ...settings(), issuer: `http://127.0.0.1:${port}` },
        5,
      ),
    ).rejects.toMatchObject({ code: "OAUTH_HTTP_REQUEST_FORBIDDEN" });
    expect(asked).toBe(0);
  });
});
