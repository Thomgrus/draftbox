import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { oidcIdentityProvider } from "../../../src/adapters/oidc/identity-provider.ts";
import { parseOidcSettings } from "../../../src/adapters/oidc/settings.ts";
import { s3FileStore } from "../../../src/adapters/s3/file-store.ts";
import { parseS3Settings } from "../../../src/adapters/s3/settings.ts";
import { parseSignInTransaction } from "../../../src/application/ports/sign-in.ts";
import { contentOf } from "../../contracts/prototype-file-store.ts";
import { hero } from "../../contracts/store.ts";
import { freePort } from "../../run-resources.ts";
import { unwrap } from "../../unwrap.ts";
import { BACK, CLIENT, startProvider } from "../oidc/provider.ts";
import { recorder } from "./records.ts";

describe("logger", () => {
  test("writes each record as a line of JSON, with its level by name, its time and its message", () => {
    const { log, lines, records } = recorder("info");

    log.info({ origin: "https://draftbox.example" }, "draftbox answers");

    expect(lines).toEqual([expect.stringMatching(/^\{.*\}\n$/)]);
    expect(records()).toMatchObject([
      {
        level: "info",
        time: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/),
        msg: "draftbox answers",
        origin: "https://draftbox.example",
      },
    ]);
  });

  test("writes nothing less severe than its level", () => {
    const { log, records } = recorder("warn");

    log.info("not written");
    log.warn("written");

    expect(records()).toMatchObject([{ level: "warn", msg: "written" }]);
  });

  test("writes what was thrown that is no error as it is", () => {
    const { log, records } = recorder();

    log.fatal({ err: "missing-database-url" }, "draftbox cannot start");

    expect(records()).toMatchObject([{ err: "missing-database-url" }]);
  });

  test("writes an error with its kind, its message, its stack and its cause, and nothing of how the storage was asked", async () => {
    const { log, lines, records } = recorder();
    const settings = {
      endpoint: `http://127.0.0.1:${await freePort()}`,
      region: "eu-west-3",
      bucket: "draftbox-files",
      accessKeyId: "access-key-id",
      secretAccessKey: "secret-access-key",
    };
    const files = s3FileStore(unwrap(parseS3Settings(settings)), 1000);
    const content = contentOf(new TextEncoder().encode("<h1>Hero</h1>"));

    const error = await files.missing(hero.id, [content]).catch((e) => e);
    log.error({ err: error }, "draftbox reports an error");

    expect(records()).toMatchObject([
      {
        err: {
          type: "StorageUnreachableError",
          message: "",
          stack: expect.any(String),
          cause: { type: "TypeError", message: "fetch failed" },
        },
      },
    ]);
    for (const secret of ["access-key-id", "Signature", content.hash]) {
      expect(lines.join("")).not.toContain(secret);
    }
  });
});

describe("logger, of what the identity provider reports", () => {
  let world: Awaited<ReturnType<typeof startProvider>>;
  const EMAIL = "guest@example.com";

  beforeAll(async () => {
    world = await startProvider();
  });

  afterAll(() => world.stop());

  // Signs in with a transaction that forge spoils, and with the browser's
  // way to the provider that alter spoils. Resolves to what the provider
  // sent back and to the transaction, as the adapter keeps it: everything
  // that must stay out of the lines.
  async function signIn(
    log: ReturnType<typeof recorder>["log"],
    forge: (parts: string[]) => string[],
    alter: (to: URLSearchParams) => void = () => {},
  ) {
    const settings = parseOidcSettings({
      issuer: world.issuer,
      clientId: CLIENT.id,
      clientSecret: CLIENT.secret,
      redirectUri: BACK,
    });
    const provider = await oidcIdentityProvider(unwrap(settings), 5, (err) =>
      log.error({ err }, "draftbox reports an error"),
    );
    const { url, transaction } = await provider.begin();
    const altered = new URL(url);
    alter(altered.searchParams);
    const back = await world.prove(altered.href, { email: EMAIL });
    const forged = forge(transaction.split("."));
    await provider.finish(
      back,
      unwrap(parseSignInTransaction(forged.join("."))),
    );
    const sent = [back.get("code"), back.get("state")];
    return [...sent, ...transaction.split("."), ...forged].filter(
      (secret) => secret !== null && secret !== "",
    );
  }

  test.each<
    [
      string,
      string,
      string,
      (parts: string[]) => string[],
      ((to: URLSearchParams) => void)?,
    ]
  >([
    [
      "an ID token with another nonce",
      "ClientError",
      "OAUTH_JWT_CLAIM_COMPARISON_FAILED",
      ([v = "", s = ""]) => [v, s, "another-nonce"],
    ],
    [
      "another state",
      "ClientError",
      "OAUTH_INVALID_RESPONSE",
      ([v = "", , n = ""]) => [v, "another-state", n],
    ],
    [
      "an error in place of a code",
      "AuthorizationResponseError",
      "OAUTH_AUTHORIZATION_RESPONSE_ERROR",
      (parts) => parts,
      (to) => to.set("scope", "email"),
    ],
    [
      "a refusal of the verifier",
      "ResponseBodyError",
      "OAUTH_RESPONSE_BODY_ERROR",
      ([, s = "", n = ""]) => ["A".repeat(42), s, n],
    ],
  ])(
    "writes %s with its kind, and none of the code, the state, the nonce, the verifier or the e-mail address",
    async (_, type, code, forge, alter) => {
      const { log, lines, records } = recorder();

      const secrets = await signIn(log, forge, alter);

      expect(records()).toMatchObject([{ err: { type, code } }]);
      for (const secret of [EMAIL, ...secrets]) {
        expect(lines.join("")).not.toContain(secret);
      }
    },
  );
});
