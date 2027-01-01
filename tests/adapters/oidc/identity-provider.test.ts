import { createServer } from "node:net";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  onTestFinished,
  test,
} from "vitest";
import { oidcIdentityProvider } from "../../../src/adapters/oidc/identity-provider.ts";
import { parseOidcSettings } from "../../../src/adapters/oidc/settings.ts";
import { parseSignInTransaction } from "../../../src/application/ports/sign-in.ts";
import { identityProviderContract } from "../../contracts/identity-provider.ts";
import { freePort } from "../../run-resources.ts";
import { unwrap } from "../../unwrap.ts";
import { BACK, CLIENT, startProvider } from "./provider.ts";

let world: Awaited<ReturnType<typeof startProvider>>;

beforeAll(async () => {
  world = await startProvider();
});

afterAll(() => world.stop());

// 32 random bytes, or the SHA-256 of a verifier, in base64url.
const SECRET = /^[A-Za-z0-9_-]{43}$/;

// A connection the provider refuses, or one it had kept open and closed.
const NO_ANSWER = /^(ECONNREFUSED|UND_ERR_SOCKET)$/;

// What the adapter told of the sign-ins it refused, in this test.
let reported: unknown[] = [];
const report = (error: unknown) => reported.push(error);

beforeEach(() => {
  reported = [];
});

// The kind of each thing told.
const told = () =>
  reported.map((error) => (error instanceof Error ? error.name : error));

function settings(
  other: { readonly issuer?: string; readonly clientSecret?: string } = {},
) {
  return unwrap(
    parseOidcSettings({
      issuer: world.issuer,
      clientId: CLIENT.id,
      clientSecret: CLIENT.secret,
      redirectUri: BACK,
      ...other,
    }),
  );
}

describe("OpenID Connect identity provider", () => {
  identityProviderContract(async () => ({
    provider: await oidcIdentityProvider(settings(), 5, report),
    prove: world.prove,
    decline: world.decline,
  }));

  test("sends the browser to the provider for a code only this sign-in can redeem, and for the address", async () => {
    const provider = await oidcIdentityProvider(settings(), 5, report);

    const asked = [
      await provider.begin("any"),
      await provider.begin("any"),
    ].map(({ url }) => new URL(url));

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

  test("has the provider ask which account, for someone who is to choose, and brings them back as that one", async () => {
    const provider = await oidcIdentityProvider(settings(), 5, report);

    const any = await provider.begin("any");
    const chosen = await provider.begin("chosen");
    const back = await world.prove(chosen.url, { email: "guest@example.com" });

    const asked = (url: string) => new URL(url).searchParams.get("prompt");
    expect(asked(any.url)).toBeNull();
    expect(asked(chosen.url)).toBe("select_account");
    expect(await provider.finish(back, chosen.transaction)).toEqual({
      ok: true,
      value: "guest@example.com",
    });
  });

  test.each([
    ["its state twice", (back: URLSearchParams) => back.append("state", "x")],
    ["another issuer's name", (back: URLSearchParams) => back.set("iss", BACK)],
    ["no issuer's name", (back: URLSearchParams) => back.delete("iss")],
    ["tokens of its own", (back: URLSearchParams) => back.set("id_token", "x")],
  ])("refuses a proof that came back with %s", async (_, spoil) => {
    const provider = await oidcIdentityProvider(settings(), 5, report);
    const { url, transaction } = await provider.begin("any");
    const back = await world.prove(url, { email: "guest@example.com" });

    spoil(back);

    expect(await provider.finish(back, transaction)).toEqual({
      ok: false,
      error: "sign-in-refused",
    });
    expect(told()).toEqual(["ClientError"]);
  });

  test.each<[string, (...parts: string[]) => string, string[]]>([
    ["another verifier", (_, s, n) => `${"A".repeat(43)}.${s}.${n}`, []],
    [
      "a verifier too short for the provider",
      (_, s, n) => `${"A".repeat(42)}.${s}.${n}`,
      ["ResponseBodyError"],
    ],
    [
      "a verifier too long for the provider",
      (_, s, n) => `${"A".repeat(129)}.${s}.${n}`,
      ["ResponseBodyError"],
    ],
    ["another state", (v, _, n) => `${v}.other.${n}`, ["ClientError"]],
    ["another nonce", (v, s) => `${v}.${s}.other`, ["ClientError"]],
    ["no verifier", (_, s, n) => `.${s}.${n}`, []],
    ["no state", (v, _, n) => `${v}..${n}`, []],
    ["no nonce", (v, s) => `${v}.${s}.`, []],
    ["one part", (v) => `${v}`, []],
    ["two parts", (v, s) => `${v}.${s}`, []],
    ["a part before", (v, s, n) => `more.${v}.${s}.${n}`, []],
  ])(
    "refuses a browser that forged a transaction with %s",
    async (_, forge, doubts) => {
      const provider = await oidcIdentityProvider(settings(), 5, report);
      const { url, transaction } = await provider.begin("any");
      const back = await world.prove(url, { email: "guest@example.com" });

      const forged = forge(...transaction.split("."));

      expect(
        await provider.finish(back, unwrap(parseSignInTransaction(forged))),
      ).toEqual({ ok: false, error: "sign-in-refused" });
      expect(told()).toEqual(doubts);
    },
  );

  test.each([
    [
      "another nonce",
      (to: URLSearchParams) => to.set("nonce", "other"),
      ["ClientError"],
    ],
    ["no nonce", (to: URLSearchParams) => to.delete("nonce"), ["ClientError"]],
    [
      "no asking who signs in",
      (to: URLSearchParams) => to.set("scope", "email"),
      ["AuthorizationResponseError"],
    ],
    [
      "another challenge",
      (to: URLSearchParams) => to.set("code_challenge", "A".repeat(43)),
      [],
    ],
    [
      "no challenge",
      (to: URLSearchParams) => {
        to.delete("code_challenge");
        to.delete("code_challenge_method");
      },
      ["ResponseBodyError"],
    ],
  ])(
    "refuses a browser that went to the provider with %s",
    async (_, alter, doubts) => {
      const provider = await oidcIdentityProvider(settings(), 5, report);
      const { url, transaction } = await provider.begin("any");
      const altered = new URL(url);
      alter(altered.searchParams);

      const back = await world.prove(altered.href, {
        email: "guest@example.com",
      });

      expect(await provider.finish(back, transaction)).toEqual({
        ok: false,
        error: "sign-in-refused",
      });
      expect(told()).toEqual(doubts);
    },
  );

  test("tells nothing of someone who declined, nor of a proof used twice", async () => {
    const provider = await oidcIdentityProvider(settings(), 5, report);
    const declined = await provider.begin("any");
    const used = await provider.begin("any");
    const back = await world.prove(used.url, { email: "guest@example.com" });
    await provider.finish(back, used.transaction);

    await provider.finish(
      await world.decline(declined.url),
      declined.transaction,
    );
    await provider.finish(back, used.transaction);

    expect(told()).toEqual([]);
  });

  test("fails, and refuses no one, when the provider cannot be asked", async () => {
    const other = await startProvider();
    const provider = await oidcIdentityProvider(
      settings({ issuer: other.issuer }),
      5,
      report,
    );
    const { url, transaction } = await provider.begin("any");
    const back = await other.prove(url, { email: "guest@example.com" });
    await other.stop();

    await expect(provider.finish(back, transaction)).rejects.toMatchObject({
      name: "TypeError",
      cause: { code: expect.stringMatching(NO_ANSWER) },
    });
  });

  test.each([
    ["something went wrong on its side", "server_error"],
    ["it has nobody choose an account", "account_selection_required"],
  ])("refuses, and tells why, when the provider says %s", async (_, error) => {
    const provider = await oidcIdentityProvider(settings(), 5, report);
    const { url, transaction } = await provider.begin("any");
    const back = await world.decline(url);

    back.set("error", error);

    expect(await provider.finish(back, transaction)).toEqual({
      ok: false,
      error: "sign-in-refused",
    });
    expect(told()).toEqual(["AuthorizationResponseError"]);
  });

  test("refuses, and tells why, when the provider redeems a code without telling who signed in", async () => {
    const other = await startProvider();
    onTestFinished(() => other.stop());
    const provider = await oidcIdentityProvider(
      settings({ issuer: other.issuer }),
      5,
      report,
    );
    const { url, transaction } = await provider.begin("any");
    const back = await other.prove(url, { email: "guest@example.com" });
    other.forgetWho();

    expect(await provider.finish(back, transaction)).toEqual({
      ok: false,
      error: "sign-in-refused",
    });
    expect(told()).toEqual(["ClientError"]);
  });

  test("fails, and refuses no one, when the provider breaks down", async () => {
    const other = await startProvider();
    onTestFinished(() => other.stop());
    const provider = await oidcIdentityProvider(
      settings({ issuer: other.issuer }),
      5,
      report,
    );
    const { url, transaction } = await provider.begin("any");
    const back = await other.prove(url, { email: "guest@example.com" });
    other.breakDown();

    await expect(provider.finish(back, transaction)).rejects.toMatchObject({
      name: "ClientError",
      code: "OAUTH_RESPONSE_IS_NOT_CONFORM",
    });
    expect(told()).toEqual([]);
  });

  test("fails, and refuses no one, when the provider does not know the application", async () => {
    const provider = await oidcIdentityProvider(
      settings({ clientSecret: "another-secret" }),
      5,
      report,
    );
    const { url, transaction } = await provider.begin("any");
    const back = await world.prove(url, { email: "guest@example.com" });

    await expect(provider.finish(back, transaction)).rejects.toMatchObject({
      name: "ResponseBodyError",
      error: "invalid_client",
    });
  });

  test("fails to be made when the issuer cannot be asked how it works", async () => {
    const other = await startProvider();
    await other.stop();

    await expect(
      oidcIdentityProvider(settings({ issuer: other.issuer }), 5, report),
    ).rejects.toMatchObject({
      name: "TypeError",
      cause: { code: expect.stringMatching(NO_ANSWER) },
    });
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
        settings({ issuer: `https://127.0.0.1:${port}` }),
        1,
        report,
      ),
    ).rejects.toMatchObject({ code: "OAUTH_TIMEOUT" });
    expect(Date.now() - began).toBeLessThan(4000);
  });
});
