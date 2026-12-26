import { describe, expect, test } from "vitest";
import {
  parseDrain,
  parseListenSettings,
} from "../../../src/adapters/node/settings.ts";

describe("where the server listens", () => {
  test("is this machine alone unless told otherwise", () => {
    expect(parseListenSettings({ PORT: "8443" })).toEqual({
      ok: true,
      value: { host: "127.0.0.1", port: 8443 },
    });
  });

  test("is the address it is told", () => {
    expect(parseListenSettings({ HOST: "0.0.0.0", PORT: "1" })).toEqual({
      ok: true,
      value: { host: "0.0.0.0", port: 1 },
    });
  });

  test("is an address of the other kind", () => {
    expect(parseListenSettings({ HOST: "::1", PORT: "8443" })).toEqual({
      ok: true,
      value: { host: "::1", port: 8443 },
    });
  });

  test.each([
    ["empty", ""],
    ["a name", "localhost"],
  ])("is refused with a host that is %s", (_, host) => {
    expect(parseListenSettings({ HOST: host, PORT: "8443" })).toEqual({
      ok: false,
      error: "invalid-host",
    });
  });

  test("goes up to the highest port", () => {
    expect(parseListenSettings({ PORT: "65535" })).toEqual({
      ok: true,
      value: { host: "127.0.0.1", port: 65535 },
    });
  });

  test("is refused without a port", () => {
    expect(parseListenSettings({})).toEqual({
      ok: false,
      error: "missing-port",
    });
  });

  test.each([
    ["empty", ""],
    ["zero", "0"],
    ["above the highest", "65536"],
    ["of six digits", "100000"],
    ["with a leading zero", "08443"],
    ["with a sign", "+8443"],
    ["followed by something", "8443 "],
    ["preceded by something", " 8443"],
    ["in another notation", "0x50"],
  ])("is refused with a port that is %s", (_, port) => {
    expect(parseListenSettings({ PORT: port })).toEqual({
      ok: false,
      error: "invalid-port",
    });
  });

  test("shows the certificate it is given, with its key", () => {
    expect(
      parseListenSettings({
        PORT: "8443",
        DRAFTBOX_TLS_CERT: "/run/cert.pem",
        DRAFTBOX_TLS_KEY: "/run/key.pem",
      }),
    ).toEqual({
      ok: true,
      value: {
        host: "127.0.0.1",
        port: 8443,
        tls: { cert: "/run/cert.pem", key: "/run/key.pem" },
      },
    });
  });

  test.each([
    ["a certificate without its key", { DRAFTBOX_TLS_CERT: "/run/cert.pem" }],
    ["a key without its certificate", { DRAFTBOX_TLS_KEY: "/run/key.pem" }],
  ])("is refused with %s", (_, files) => {
    expect(parseListenSettings({ PORT: "8443", ...files })).toEqual({
      ok: false,
      error: "incomplete-tls-settings",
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
