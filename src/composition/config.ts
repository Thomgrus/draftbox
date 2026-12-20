import type { Brand } from "../domain/brand.ts";
import { type Email, parseEmail } from "../domain/email.ts";
import type { Result } from "../domain/result.ts";

// A host name as a URL spells it: lowercase, with no port and no final dot.
type HostName = Brand<string, "HostName">;

// What an installation decides for itself.
export type Config = {
  // The application answers at this host name, and each prototype at the
  // subdomain of it named after the prototype's id.
  readonly domain: HostName;
  // Who may create spaces.
  readonly creators: ReadonlySet<Email>;
};

const LABEL = "[a-z0-9]([a-z0-9-]*[a-z0-9])?";
const HOST_NAME = new RegExp(`^${LABEL}(\\.${LABEL})+$`);

function isHostName(input: string | undefined): input is HostName {
  return input?.match(HOST_NAME) != null;
}

function parseCreators(
  input: string | undefined,
): ReadonlySet<Email> | undefined {
  if (input === undefined) return undefined;
  const creators = new Set<Email>();
  for (const entry of input.split(",")) {
    const parsed = parseEmail(entry);
    if (!parsed.ok) return undefined;
    creators.add(parsed.value);
  }
  return creators;
}

// DRAFTBOX_CREATORS lists e-mail addresses, separated by commas.
export function parseConfig(env: {
  readonly DRAFTBOX_DOMAIN?: string | undefined;
  readonly DRAFTBOX_CREATORS?: string | undefined;
}): Result<Config, "invalid-domain" | "invalid-creators"> {
  const domain = env.DRAFTBOX_DOMAIN;
  if (!isHostName(domain)) return { ok: false, error: "invalid-domain" };
  const creators = parseCreators(env.DRAFTBOX_CREATORS);
  if (creators === undefined) return { ok: false, error: "invalid-creators" };
  return { ok: true, value: { domain, creators } };
}
