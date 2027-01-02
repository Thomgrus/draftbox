import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import {
  parseCaptureConfig,
  parseConfig,
  parseDrain,
  parseSweepConfig,
  parseUploadsConfig,
} from "../../src/composition/config.ts";

// A host name of that many characters, in labels of the greatest length.
function nameOf(length: number): string {
  const name = `${"a".repeat(63)}.`.repeat(3);
  return `${name}${"a".repeat(length - name.length)}`;
}

const env = {
  DRAFTBOX_ORIGIN: "https://draftbox.example",
  DRAFTBOX_PROTOTYPES_DOMAIN: "prototypes.example",
  DRAFTBOX_CREATORS: "owner@example.com, Second@Example.com",
  DATABASE_URL: "postgres://user:secret@db.example/draftbox",
  DRAFTBOX_STORAGE_ENDPOINT: "https://s3.eu-west-3.amazonaws.com",
  DRAFTBOX_STORAGE_REGION: "eu-west-3",
  DRAFTBOX_STORAGE_BUCKET: "draftbox-files",
  DRAFTBOX_STORAGE_ACCESS_KEY_ID: "key-id",
  DRAFTBOX_STORAGE_SECRET_ACCESS_KEY: "key-secret",
  DRAFTBOX_OIDC_ISSUER: "https://accounts.google.com",
  DRAFTBOX_OIDC_CLIENT_ID: "client-id.apps.example",
  DRAFTBOX_OIDC_CLIENT_SECRET: "client-secret",
};

describe("parseConfig", () => {
  test("reads where the application and the prototypes answer, and who may create spaces", () => {
    expect(parseConfig(env)).toEqual({
      ok: true,
      value: {
        origin: "https://draftbox.example",
        prototypesDomain: "prototypes.example",
        creators: new Set(["owner@example.com", "second@example.com"]),
        publicLinks: false,
        database: "postgres://user:secret@db.example/draftbox",
        storage: {
          publicEndpoint: "https://s3.eu-west-3.amazonaws.com",
          internalEndpoint: "https://s3.eu-west-3.amazonaws.com",
          region: "eu-west-3",
          bucket: "draftbox-files",
          accessKeyId: "key-id",
          secretAccessKey: "key-secret",
        },
        identity: {
          issuer: "https://accounts.google.com",
          clientId: "client-id.apps.example",
          clientSecret: "client-secret",
          redirectUri: "https://draftbox.example/sign-in/callback",
        },
      },
    });
  });

  test.each([
    ["on", true],
    ["off", false],
  ])("reads whether a prototype may be public: %s", (value, publicLinks) => {
    expect(parseConfig({ ...env, DRAFTBOX_PUBLIC_LINKS: value })).toMatchObject(
      { ok: true, value: { publicLinks } },
    );
  });

  test.each(["", "true", "ON", "1", " on", "onoff"])(
    "refuses a setting of public links that is neither on nor off: '%s'",
    (value) => {
      expect(parseConfig({ ...env, DRAFTBOX_PUBLIC_LINKS: value })).toEqual({
        ok: false,
        error: "invalid-public-links",
      });
    },
  );

  test("has nothing to say of privacy when an installation says nothing", () => {
    const parsed = parseConfig(env);

    expect(parsed.ok && parsed.value.privacy).toBeUndefined();
    expect(parsed.ok).toBe(true);
  });

  test("reads who answers for what is kept, how to write to them, and the paragraphs of each language", () => {
    expect(
      parseConfig({
        ...env,
        DRAFTBOX_PUBLISHER: " Ada Example ",
        DRAFTBOX_CONTACT: "Privacy@Example.com",
        DRAFTBOX_PRIVACY_EN:
          "\n\n  One, on  \n  two\nlines. \n\nTwo.\r\n \t\r\n\r\nThree.\n\n",
        DRAFTBOX_PRIVACY_FR: "Un\u00a0: seul.",
      }),
    ).toMatchObject({
      ok: true,
      value: {
        privacy: {
          publisher: "Ada Example",
          contact: "privacy@example.com",
          told: {
            en: ["One, on two lines.", "Two.", "Three."],
            fr: ["Un\u00a0: seul."],
          },
        },
      },
    });
  });

  const told = {
    DRAFTBOX_PUBLISHER: "Ada Example",
    DRAFTBOX_CONTACT: "privacy@example.com",
    DRAFTBOX_PRIVACY_EN: "One.",
    DRAFTBOX_PRIVACY_FR: "Un.",
  };

  test.each([
    ["missing-publisher", "DRAFTBOX_PUBLISHER"],
    ["missing-contact", "DRAFTBOX_CONTACT"],
    ["missing-privacy-en", "DRAFTBOX_PRIVACY_EN"],
    ["missing-privacy-fr", "DRAFTBOX_PRIVACY_FR"],
  ])(
    "refuses with %s when %s alone is not set of what is said about privacy",
    (error, variable) => {
      expect(parseConfig({ ...env, ...told, [variable]: undefined })).toEqual({
        ok: false,
        error,
      });
    },
  );

  test.each([
    ["invalid-publisher", "DRAFTBOX_PUBLISHER", ""],
    ["invalid-publisher", "DRAFTBOX_PUBLISHER", "Ada\nExample"],
    ["invalid-contact", "DRAFTBOX_CONTACT", ""],
    ["invalid-contact", "DRAFTBOX_CONTACT", "https://example.com/contact"],
    ["invalid-privacy-en", "DRAFTBOX_PRIVACY_EN", " \n\n "],
    ["invalid-privacy-en", "DRAFTBOX_PRIVACY_EN", "One.\n\n\u200b\n\nThree."],
    ["invalid-privacy-fr", "DRAFTBOX_PRIVACY_FR", ""],
  ])("refuses with %s what %s holds in %j", (error, variable, value) => {
    expect(parseConfig({ ...env, ...told, [variable]: value })).toEqual({
      ok: false,
      error,
    });
  });

  test.each([
    "https://accounts.google.com/",
    "https://login.example/realms/main",
    "https://login.example:8443/tenant/v2.0",
  ])("takes %s as the issuer that vouches for who signs in", (issuer) => {
    expect(parseConfig({ ...env, DRAFTBOX_OIDC_ISSUER: issuer })).toMatchObject(
      {
        ok: true,
        value: { identity: { issuer } },
      },
    );
  });

  test.each([
    ["issuer", "DRAFTBOX_OIDC_ISSUER", ""],
    ["issuer", "DRAFTBOX_OIDC_ISSUER", "accounts.google.com"],
    ["issuer", "DRAFTBOX_OIDC_ISSUER", "http://accounts.google.com"],
    ["issuer", "DRAFTBOX_OIDC_ISSUER", "http://localhost:3000"],
    ["issuer", "DRAFTBOX_OIDC_ISSUER", "https://login.example?tenant=a"],
    ["issuer", "DRAFTBOX_OIDC_ISSUER", "https://login.example/#a"],
    ["issuer", "DRAFTBOX_OIDC_ISSUER", "https://user@login.example"],
    ["issuer", "DRAFTBOX_OIDC_ISSUER", "https://Login.example"],
    ["issuer", "DRAFTBOX_OIDC_ISSUER", " https://login.example"],
    ["client-id", "DRAFTBOX_OIDC_CLIENT_ID", ""],
    ["client-id", "DRAFTBOX_OIDC_CLIENT_ID", "client id"],
    ["client-id", "DRAFTBOX_OIDC_CLIENT_ID", "client-id\n"],
    ["client-id", "DRAFTBOX_OIDC_CLIENT_ID", "\tclient-id"],
    ["client-secret", "DRAFTBOX_OIDC_CLIENT_SECRET", ""],
    ["client-secret", "DRAFTBOX_OIDC_CLIENT_SECRET", "client secret"],
    ["client-secret", "DRAFTBOX_OIDC_CLIENT_SECRET", "secret\n"],
    ["client-secret", "DRAFTBOX_OIDC_CLIENT_SECRET", "é-secret"],
  ])("refuses as %s what %s holds in %j", (setting, variable, value) => {
    expect(parseConfig({ ...env, [variable]: value })).toEqual({
      ok: false,
      error: `invalid-identity-${setting}`,
    });
  });

  test.each([
    ["issuer", "DRAFTBOX_OIDC_ISSUER"],
    ["client-id", "DRAFTBOX_OIDC_CLIENT_ID"],
    ["client-secret", "DRAFTBOX_OIDC_CLIENT_SECRET"],
  ])("asks for the %s when %s is not set", (setting, variable) => {
    expect(parseConfig({ ...env, [variable]: undefined })).toEqual({
      ok: false,
      error: `missing-identity-${setting}`,
    });
  });

  test.each([
    "https://draftbox.example:8443",
    "http://draftbox.localhost:3000",
    "http://draftbox.localhost",
    `https://${nameOf(253)}`,
  ])("takes %s as an origin", (origin) => {
    expect(parseConfig({ ...env, DRAFTBOX_ORIGIN: origin })).toMatchObject({
      ok: true,
      value: { origin },
    });
  });

  test.each([
    ["a host name alone", "draftbox.example"],
    ["a URL with a path", "https://draftbox.example/"],
    ["a URL with a query", "https://draftbox.example?a=1"],
    ["a URL with a user", "https://user@draftbox.example"],
    ["spelled with capitals", "https://Draftbox.example"],
    ["spelled with the port of its scheme", "https://draftbox.example:443"],
    ["without encryption on another machine", "http://draftbox.example"],
    ["a host that only ends like localhost", "http://draftboxlocalhost"],
    ["of another scheme, even locally", "ftp://draftbox.localhost"],
    ["at a host spelled with its final dot", "https://draftbox.example."],
    ["at an IP address", "https://127.0.0.1"],
    ["at an IP address of version 6", "https://[::1]"],
    ["at a host name that is too long", `https://${nameOf(254)}`],
  ])("refuses an origin that is %s", (_, origin) => {
    expect(parseConfig({ ...env, DRAFTBOX_ORIGIN: origin })).toEqual({
      ok: false,
      error: "invalid-origin",
    });
  });

  test.each([
    "prototypes.localhost",
    "prototype.draftbox.example",
    "box.example",
    "other",
    "a.b",
    "prototypes.fr",
    nameOf(240),
    "1a-b.example",
    "xn--caf-dma.example",
    `${"a".repeat(63)}.example`,
  ])("takes %s as the prototypes domain", (domain) => {
    expect(
      parseConfig({ ...env, DRAFTBOX_PROTOTYPES_DOMAIN: domain }),
    ).toMatchObject({ ok: true, value: { prototypesDomain: domain } });
  });

  test.each([
    ["empty", ""],
    ["an origin", "https://prototypes.example"],
    ["a host with a port", "prototypes.example:8443"],
    ["a host with a path", "prototypes.example/"],
    ["spelled with capitals", "Prototypes.example"],
    ["spelled with a space", "prototypes .example"],
    ["spelled with its final dot", "prototypes.example."],
    ["spelled with an empty label", "prototypes..example"],
    ["spelled with a wildcard", "*.prototypes.example"],
    ["spelled with an underscore", "proto_types.example"],
    ["spelled with an accent", "café.example"],
    ["with a label that starts with a hyphen", "-prototypes.example"],
    ["with a label that ends with a hyphen", "prototypes-.example"],
    ["with a label that is too long", `${"a".repeat(64)}.example`],
    ["an IP address", "127.0.0.1"],
    ["too long to leave room for a prototype's id", nameOf(241)],
    ["a name whose last label starts with a digit", "prototypes.1x"],
    ["a name whose last label only holds a letter", "prototypes.1x.2a"],
  ])("refuses a prototypes domain that is %s", (_, domain) => {
    expect(parseConfig({ ...env, DRAFTBOX_PROTOTYPES_DOMAIN: domain })).toEqual(
      { ok: false, error: "invalid-prototypes-domain" },
    );
  });

  test.each([
    ["the application's own host", "draftbox.example"],
    ["a domain the application's host is under", "example"],
  ])("refuses a prototypes domain that is %s", (_, domain) => {
    expect(
      parseConfig({
        ...env,
        DRAFTBOX_ORIGIN: "https://draftbox.example:8443",
        DRAFTBOX_PROTOTYPES_DOMAIN: domain,
      }),
    ).toEqual({ ok: false, error: "overlapping-prototypes-domain" });
  });

  test.each([
    "https://storage.example/behind/a/path",
    "https://storage.example:9000",
    "https://storage.example/",
    "https://storage.example/behind/a/path/",
    "https://storage.example/A.b_c~d-9",
    "http://localhost:7070",
    "http://127.0.0.1:7070",
    "http://[::1]:7070",
  ])("takes %s as the storage endpoint", (endpoint) => {
    expect(
      parseConfig({ ...env, DRAFTBOX_STORAGE_ENDPOINT: endpoint }),
    ).toMatchObject({
      ok: true,
      value: {
        storage: { publicEndpoint: endpoint, internalEndpoint: endpoint },
      },
    });
  });

  test("takes an address of the storage for the server alone, without encryption at any host", async () => {
    const publicEndpoint = env.DRAFTBOX_STORAGE_ENDPOINT;
    const label = fc.stringMatching(/^[a-z]([a-z0-9]|-[a-z0-9]){0,9}$/);
    await fc.assert(
      fc.property(
        fc.constantFrom("http", "https"),
        fc.array(label, { minLength: 1, maxLength: 3 }),
        fc.constantFrom("", ":7070", ":9000"),
        fc.constantFrom("", "/", "/behind/a.path", "/behind/"),
        (scheme, labels, port, path) => {
          const address = `${scheme}://${labels.join(".")}${port}${path}`;
          expect(
            parseConfig({
              ...env,
              DRAFTBOX_STORAGE_INTERNAL_ENDPOINT: address,
            }),
          ).toMatchObject({
            ok: true,
            value: { storage: { publicEndpoint, internalEndpoint: address } },
          });
        },
      ),
    );
  });

  test.each([
    ["empty", ""],
    ["no address", "storage:7070"],
    ["of another scheme", "ftp://storage"],
    ["spelled with capitals", "http://Storage:7070"],
    ["spelled with a space around", "http://storage:7070 "],
    ["with the port of its scheme", "http://storage:80"],
    ["with an encoded slash in its path", "http://storage/a%2Fb"],
    ["with a password", "http://:secret@storage"],
    ["with a query", "http://storage/?a=1"],
    ["with a fragment", "http://storage/#a"],
  ])("refuses an address of the storage for the server that is %s", (_, to) => {
    expect(
      parseConfig({ ...env, DRAFTBOX_STORAGE_INTERNAL_ENDPOINT: to }),
    ).toEqual({ ok: false, error: "invalid-storage-internal-endpoint" });
  });

  test.each([
    ["no address", "storage.example"],
    ["without encryption on another machine", "http://storage.example"],
    ["at another name of this machine", "http://storage.localhost"],
    ["a host that only ends like localhost", "http://storagelocalhost"],
    ["this machine spelled another way", "http://127.1"],
    ["spelled with capitals", "https://Storage.example"],
    ["spelled with a space around", " https://storage.example"],
    ["spelled with steps back in its path", "https://storage.example/a/../b"],
    ["with an empty query", "https://storage.example/?"],
    ["with an empty fragment", "https://storage.example/a#"],
    ["with the port of its scheme", "https://storage.example:443"],
    ["with a plus in its path", "https://storage.example/a+b"],
    ["with an encoded slash in its path", "https://storage.example/a%2Fb"],
    ["with an empty part in its path", "https://storage.example//a"],
    ["a host that only starts like localhost", "http://localhost.example"],
    ["a host that only looks like this machine", "http://127a0b0c1"],
    ["of another scheme, even locally", "ftp://localhost"],
    ["with a user", "https://user@storage.example"],
    ["with a password", "https://:secret@storage.example"],
    ["with a query", "https://storage.example/?a=1"],
    ["with a fragment", "https://storage.example/#a"],
  ])("refuses a storage endpoint that is %s", (_, endpoint) => {
    expect(
      parseConfig({ ...env, DRAFTBOX_STORAGE_ENDPOINT: endpoint }),
    ).toEqual({ ok: false, error: "invalid-storage-endpoint" });
  });

  test.each(["abc", "a1.b-2", "a".repeat(63)])(
    "takes %s as the storage bucket",
    (bucket) => {
      expect(
        parseConfig({ ...env, DRAFTBOX_STORAGE_BUCKET: bucket }),
      ).toMatchObject({ ok: true, value: { storage: { bucket } } });
    },
  );

  test.each([
    ["access key id", "DRAFTBOX_STORAGE_ACCESS_KEY_ID", "AKIA_x.y-9"],
    ["access key id", "DRAFTBOX_STORAGE_ACCESS_KEY_ID", "test:tester@x=!~"],
    ["secret access key", "DRAFTBOX_STORAGE_SECRET_ACCESS_KEY", "!aZ09/+=~"],
  ])("takes a storage %s spelled %j", (_, variable, value) => {
    expect(parseConfig({ ...env, [variable]: value }).ok).toBe(true);
  });

  test.each([
    ["too short", "ab"],
    ["too long", "a".repeat(64)],
    ["spelled with capitals", "Draftbox"],
    ["spelled with a slash", "draft/box"],
    ["spelled with an underscore", "draft_box"],
    ["starting with a hyphen", "-draftbox"],
    ["ending with a dot", "draftbox."],
    ["followed by a line", "draftbox\nfiles"],
  ])("refuses a storage bucket that is %s", (_, bucket) => {
    expect(parseConfig({ ...env, DRAFTBOX_STORAGE_BUCKET: bucket })).toEqual({
      ok: false,
      error: "invalid-storage-bucket",
    });
  });

  test.each([
    ["region", "DRAFTBOX_STORAGE_REGION", ""],
    ["region", "DRAFTBOX_STORAGE_REGION", "EU"],
    ["region", "DRAFTBOX_STORAGE_REGION", "eu west"],
    ["region", "DRAFTBOX_STORAGE_REGION", "eu\nwest"],
    ["access-key-id", "DRAFTBOX_STORAGE_ACCESS_KEY_ID", ""],
    ["access-key-id", "DRAFTBOX_STORAGE_ACCESS_KEY_ID", "key id"],
    ["access-key-id", "DRAFTBOX_STORAGE_ACCESS_KEY_ID", "key\n"],
    ["access-key-id", "DRAFTBOX_STORAGE_ACCESS_KEY_ID", "key/id"],
    ["access-key-id", "DRAFTBOX_STORAGE_ACCESS_KEY_ID", "/key"],
    ["access-key-id", "DRAFTBOX_STORAGE_ACCESS_KEY_ID", "key,id"],
    ["access-key-id", "DRAFTBOX_STORAGE_ACCESS_KEY_ID", "k\u00e9y"],
    ["access-key-id", "DRAFTBOX_STORAGE_ACCESS_KEY_ID", "\u007fkey"],
    ["secret-access-key", "DRAFTBOX_STORAGE_SECRET_ACCESS_KEY", ""],
    ["secret-access-key", "DRAFTBOX_STORAGE_SECRET_ACCESS_KEY", " secret"],
    ["secret-access-key", "DRAFTBOX_STORAGE_SECRET_ACCESS_KEY", "secret\n"],
    ["secret-access-key", "DRAFTBOX_STORAGE_SECRET_ACCESS_KEY", "sec\u200bret"],
    ["secret-access-key", "DRAFTBOX_STORAGE_SECRET_ACCESS_KEY", "s\u0000"],
    ["secret-access-key", "DRAFTBOX_STORAGE_SECRET_ACCESS_KEY", "\u007fs"],
  ])("refuses a storage %s spelled %j", (name, variable, value) => {
    expect(parseConfig({ ...env, [variable]: value })).toEqual({
      ok: false,
      error: `invalid-storage-${name}`,
    });
  });

  test.each([
    ["an empty list", ""],
    ["an entry that is no address", "owner@example.com,nobody"],
    ["an empty entry", "owner@example.com,"],
  ])("refuses %s of creators", (_, creators) => {
    expect(parseConfig({ ...env, DRAFTBOX_CREATORS: creators })).toEqual({
      ok: false,
      error: "invalid-creators",
    });
  });

  test("refuses a database that is not a Postgres one", () => {
    expect(
      parseConfig({ ...env, DATABASE_URL: "mysql://db.example/draftbox" }),
    ).toEqual({ ok: false, error: "invalid-database-url" });
  });

  test.each([
    ["missing-origin", { ...env, DRAFTBOX_ORIGIN: undefined }],
    [
      "missing-prototypes-domain",
      { ...env, DRAFTBOX_PROTOTYPES_DOMAIN: undefined },
    ],
    ["missing-creators", { ...env, DRAFTBOX_CREATORS: undefined }],
    ["missing-database-url", { ...env, DATABASE_URL: undefined }],
    [
      "missing-storage-endpoint",
      { ...env, DRAFTBOX_STORAGE_ENDPOINT: undefined },
    ],
    ["missing-storage-region", { ...env, DRAFTBOX_STORAGE_REGION: undefined }],
    ["missing-storage-bucket", { ...env, DRAFTBOX_STORAGE_BUCKET: undefined }],
    [
      "missing-storage-access-key-id",
      { ...env, DRAFTBOX_STORAGE_ACCESS_KEY_ID: undefined },
    ],
    [
      "missing-storage-secret-access-key",
      { ...env, DRAFTBOX_STORAGE_SECRET_ACCESS_KEY: undefined },
    ],
  ])("says %s of a variable that is not set", (error, partial) => {
    expect(parseConfig(partial)).toEqual({ ok: false, error });
  });
});

describe("parseSweepConfig", () => {
  test("reads where things are kept, and needs nothing else", () => {
    const kept = {
      DATABASE_URL: env.DATABASE_URL,
      DRAFTBOX_STORAGE_ENDPOINT: env.DRAFTBOX_STORAGE_ENDPOINT,
      DRAFTBOX_STORAGE_REGION: env.DRAFTBOX_STORAGE_REGION,
      DRAFTBOX_STORAGE_BUCKET: env.DRAFTBOX_STORAGE_BUCKET,
      DRAFTBOX_STORAGE_ACCESS_KEY_ID: env.DRAFTBOX_STORAGE_ACCESS_KEY_ID,
      DRAFTBOX_STORAGE_SECRET_ACCESS_KEY:
        env.DRAFTBOX_STORAGE_SECRET_ACCESS_KEY,
    };
    const whole = parseConfig(env);

    expect(parseSweepConfig(kept)).toEqual({
      ok: true,
      value: {
        database: whole.ok && whole.value.database,
        storage: whole.ok && whole.value.storage,
      },
    });
  });

  test.each([
    ["missing-database-url", { ...env, DATABASE_URL: undefined }],
    ["missing-storage-bucket", { ...env, DRAFTBOX_STORAGE_BUCKET: undefined }],
  ])("refuses with %s", (error, changed) => {
    expect(parseSweepConfig(changed)).toEqual({ ok: false, error });
  });
});

describe("parseCaptureConfig", () => {
  const camera = { DRAFTBOX_CAMERA: "http://camera:3000" };

  test("reads what the sweep does, and where the camera is", () => {
    const kept = parseSweepConfig(env);

    expect(parseCaptureConfig({ ...env, ...camera })).toEqual({
      ok: true,
      value: {
        ...(kept.ok && kept.value),
        camera: camera.DRAFTBOX_CAMERA,
      },
    });
  });

  test.each([
    ["missing-camera", env],
    ["invalid-camera", { ...env, DRAFTBOX_CAMERA: "camera" }],
    ["missing-database-url", { ...env, ...camera, DATABASE_URL: undefined }],
  ])("refuses with %s", (error, changed) => {
    expect(parseCaptureConfig(changed)).toEqual({ ok: false, error });
  });
});

describe("parseUploadsConfig", () => {
  const needed = {
    DRAFTBOX_ORIGIN: env.DRAFTBOX_ORIGIN,
    DRAFTBOX_STORAGE_ENDPOINT: env.DRAFTBOX_STORAGE_ENDPOINT,
    DRAFTBOX_STORAGE_REGION: env.DRAFTBOX_STORAGE_REGION,
    DRAFTBOX_STORAGE_BUCKET: env.DRAFTBOX_STORAGE_BUCKET,
    DRAFTBOX_STORAGE_ACCESS_KEY_ID: env.DRAFTBOX_STORAGE_ACCESS_KEY_ID,
    DRAFTBOX_STORAGE_SECRET_ACCESS_KEY: env.DRAFTBOX_STORAGE_SECRET_ACCESS_KEY,
  };

  test("reads where the pages are and where the files go, as the application does, and needs nothing else", () => {
    const whole = parseConfig(env);

    expect(parseUploadsConfig(needed)).toEqual({
      ok: true,
      value: {
        origin: whole.ok && whole.value.origin,
        storage: whole.ok && whole.value.storage,
      },
    });
  });

  test.each([
    ["missing-origin", { DRAFTBOX_ORIGIN: undefined }],
    ["invalid-origin", { DRAFTBOX_ORIGIN: "https://draftbox.example/" }],
    ["missing-storage-bucket", { DRAFTBOX_STORAGE_BUCKET: undefined }],
    [
      "missing-origin",
      { DRAFTBOX_ORIGIN: undefined, DRAFTBOX_STORAGE_BUCKET: undefined },
    ],
  ])("refuses with %s", (error, changed) => {
    expect(parseUploadsConfig({ ...needed, ...changed })).toEqual({
      ok: false,
      error,
    });
  });
});

describe("how long the server goes on answering once told to stop", () => {
  test("is no time unless told otherwise", () => {
    expect(parseDrain({})).toEqual({ ok: true, value: 0 });
  });

  test.each([
    ["0", 0],
    ["5", 5_000],
    ["10", 10_000],
    ["300", 300_000],
  ])("is the %s seconds it is told", (seconds, drain) => {
    expect(parseDrain({ DRAFTBOX_DRAIN_SECONDS: seconds })).toEqual({
      ok: true,
      value: drain,
    });
  });

  test.each([
    ["empty", ""],
    ["above the longest", "301"],
    ["of four digits", "1000"],
    ["with a leading zero", "05"],
    ["with a sign", "-5"],
    ["a fraction", "0.5"],
    ["followed by something", "5 "],
    ["preceded by something", " 5"],
    ["with a unit", "5s"],
  ])("is refused when it is %s", (_, seconds) => {
    expect(parseDrain({ DRAFTBOX_DRAIN_SECONDS: seconds })).toEqual({
      ok: false,
      error: "invalid-drain",
    });
  });
});
