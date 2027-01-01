import { readFile } from "node:fs/promises";
import { parseEnv } from "node:util";
import { expect, test } from "vitest";
import { parseLogLevel } from "../../src/adapters/log/settings.ts";
import { parseListenSettings } from "../../src/adapters/node/settings.ts";
import { parseTelemetrySettings } from "../../src/adapters/telemetry/settings.ts";
import {
  parseCaptureConfig,
  parseConfig,
  parseDrain,
} from "../../src/composition/config.ts";

// What the application and its commands make of an environment when they
// start.
function read(env: Record<string, string | undefined>) {
  return [
    parseConfig(env),
    parseCaptureConfig(env),
    parseListenSettings(env),
    parseDrain(env),
    parseLogLevel(env),
    parseTelemetrySettings(env, undefined),
  ];
}

test(".env.example names what the application starts with, and nothing it does not read", async () => {
  const file = await readFile(".env.example", "utf8");
  // With the variables it leaves for an installation to switch on.
  const example = parseEnv(file.replaceAll(/^#(?=[A-Z0-9_]+=)/gm, ""));

  const whole = read(example);
  const unread = Object.keys(example).filter(
    (name) =>
      JSON.stringify(read({ ...example, [name]: undefined })) ===
      JSON.stringify(whole),
  );

  expect(whole).toMatchObject([
    { ok: true },
    { ok: true },
    { ok: true },
    { ok: true },
    { ok: true },
    { ok: true },
  ]);
  expect(parseEnv(file)).not.toHaveProperty("DRAFTBOX_TLS_CERT");
  expect(example).toHaveProperty("DRAFTBOX_TLS_CERT");
  expect(unread).toEqual([]);
});
