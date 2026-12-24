import { readFile } from "node:fs/promises";
import { parseEnv } from "node:util";
import { expect, test } from "vitest";
import { parseListenSettings } from "../../src/adapters/node/settings.ts";
import { parseConfig } from "../../src/composition/config.ts";

// What the application makes of an environment when it starts.
function read(env: Record<string, string | undefined>) {
  return [parseConfig(env), parseListenSettings(env)];
}

test(".env.example sets what the application starts with, and nothing it does not read", async () => {
  const example = parseEnv(await readFile(".env.example", "utf8"));

  const whole = read(example);
  const unread = Object.keys(example).filter(
    (name) =>
      JSON.stringify(read({ ...example, [name]: undefined })) ===
      JSON.stringify(whole),
  );

  expect(whole).toMatchObject([{ ok: true }, { ok: true }]);
  expect(unread).toEqual([]);
});
