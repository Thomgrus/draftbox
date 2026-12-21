import type { Brand } from "../domain/brand.ts";
import { type Email, parseEmail } from "../domain/email.ts";
import type { Result } from "../domain/result.ts";

// Where the application answers, as a URL spells an origin: a scheme, a host
// and, unless it is the scheme's own, a port.
type Origin = Brand<string, "Origin">;

// What an installation decides for itself.
export type Config = {
  // Each prototype answers at the subdomain of this origin's host named
  // after the prototype's id.
  readonly origin: Origin;
  // Who may create spaces.
  readonly creators: ReadonlySet<Email>;
};

// A session travels with every request, so only a machine that talks to
// itself may do without encryption.
function isEncrypted(url: URL): boolean {
  return (
    url.protocol === "https:" ||
    (url.protocol === "http:" && url.hostname.endsWith(".localhost"))
  );
}

function isOrigin(input: string): input is Origin {
  if (!URL.canParse(input)) return false;
  const url = new URL(input);
  return url.origin === input && isEncrypted(url);
}

function parseCreators(input: string): ReadonlySet<Email> | undefined {
  const creators = new Set<Email>();
  for (const entry of input.split(",")) {
    const parsed = parseEmail(entry);
    if (!parsed.ok) return undefined;
    creators.add(parsed.value);
  }
  return creators;
}

type ConfigError =
  "missing-origin" | "invalid-origin" | "missing-creators" | "invalid-creators";

// DRAFTBOX_CREATORS lists e-mail addresses, separated by commas.
export function parseConfig(env: {
  readonly DRAFTBOX_ORIGIN?: string | undefined;
  readonly DRAFTBOX_CREATORS?: string | undefined;
}): Result<Config, ConfigError> {
  const { DRAFTBOX_ORIGIN: origin, DRAFTBOX_CREATORS: list } = env;
  if (origin === undefined) return { ok: false, error: "missing-origin" };
  if (!isOrigin(origin)) return { ok: false, error: "invalid-origin" };
  if (list === undefined) return { ok: false, error: "missing-creators" };
  const creators = parseCreators(list);
  if (creators === undefined) return { ok: false, error: "invalid-creators" };
  return { ok: true, value: { origin, creators } };
}
