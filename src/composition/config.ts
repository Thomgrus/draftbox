import {
  type CameraOrigin,
  type CameraOriginError,
  parseCameraOrigin,
} from "../adapters/gotenberg/settings.ts";
import { SIGN_IN_RETURN } from "../adapters/http/sign-in-addresses.ts";
import {
  type PrivacySettings,
  type PrivacySettingsError,
  parsePrivacySettings,
} from "../adapters/http/ui/privacy-settings.ts";
import {
  type OidcSettings,
  type OidcSettingsError,
  parseOidcSettings,
} from "../adapters/oidc/settings.ts";
import {
  type DatabaseUrl,
  type DatabaseUrlError,
  parseDatabaseUrl,
} from "../adapters/postgres/settings.ts";
import {
  parseS3Settings,
  type S3Settings,
  type S3SettingsError,
} from "../adapters/s3/settings.ts";
import type { Brand } from "../domain/brand.ts";
import { type Email, parseEmail } from "../domain/email.ts";
import { PROTOTYPE_ID_LENGTH } from "../domain/prototype.ts";
import type { Result } from "../domain/result.ts";

// Where the application answers, as a URL spells an origin: a scheme, a host
// name and, unless it is the scheme's own, a port.
type Origin = Brand<string, "Origin">;

// A name that the domain name system can hold, in lower case and without the
// final dot. Its last label starts with a letter, which sets it apart from an
// IP address.
type HostName = Brand<string, "HostName">;

// What the sweep needs of what an installation decides: where things are
// kept.
export type SweepConfig = {
  readonly database: DatabaseUrl;
  readonly storage: S3Settings;
};

// What taking the pictures of the prototypes needs of it: the same, and
// where the camera is.
export type CaptureConfig = SweepConfig & { readonly camera: CameraOrigin };

// What an installation decides for itself.
export type Config = {
  readonly origin: Origin;
  // Each prototype answers at the subdomain of this domain named after the
  // prototype's id. The application's own host is neither this domain nor
  // under it, so no address belongs to both. Whether the two share a
  // registrable domain is left to the installation.
  readonly prototypesDomain: HostName;
  // Who may create spaces.
  readonly creators: ReadonlySet<Email>;
  // Whether the owner of a prototype may open it to anyone who has its
  // address. Where not, those that were opened so are private again.
  readonly publicLinks: boolean;
  // Where everything but the files of the prototypes is kept.
  readonly database: DatabaseUrl;
  // Where the files of the prototypes are kept.
  readonly storage: S3Settings;
  // Who vouches for the e-mail address of someone who signs in.
  readonly identity: OidcSettings;
  // What it says of itself on the page about privacy, which it has only
  // then.
  readonly privacy: PrivacySettings | undefined;
};

const LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
const LAST_LABEL = /(^|\.)[a-z][^.]*$/;
const NAME_LENGTH = 253;

function isHostName(input: string): input is HostName {
  return (
    input.length <= NAME_LENGTH &&
    input.split(".").every((label) => LABEL.test(label)) &&
    LAST_LABEL.test(input)
  );
}

// Whether the name leaves room for a prototype's id and a dot in front of
// it.
function hasRoomForPrototypes(domain: HostName): boolean {
  return domain.length <= NAME_LENGTH - PROTOTYPE_ID_LENGTH - 1;
}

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
  return url.origin === input && isEncrypted(url) && isHostName(url.hostname);
}

function overlaps(origin: Origin, domain: HostName): boolean {
  return `.${new URL(origin).hostname}`.endsWith(`.${domain}`);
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

const SWITCH: ReadonlyMap<string | undefined, boolean> = new Map([
  [undefined, false],
  ["off", false],
  ["on", true],
]);

type ConfigError =
  | "missing-origin"
  | "invalid-origin"
  | "missing-prototypes-domain"
  | "invalid-prototypes-domain"
  | "overlapping-prototypes-domain"
  | "missing-creators"
  | "invalid-creators"
  | "invalid-public-links"
  | DatabaseUrlError
  | S3SettingsError
  | OidcSettingsError
  | PrivacySettingsError;

type StorageEnv = {
  readonly DRAFTBOX_STORAGE_ENDPOINT?: string | undefined;
  readonly DRAFTBOX_STORAGE_INTERNAL_ENDPOINT?: string | undefined;
  readonly DRAFTBOX_STORAGE_REGION?: string | undefined;
  readonly DRAFTBOX_STORAGE_BUCKET?: string | undefined;
  readonly DRAFTBOX_STORAGE_ACCESS_KEY_ID?: string | undefined;
  readonly DRAFTBOX_STORAGE_SECRET_ACCESS_KEY?: string | undefined;
};

type KeptEnv = StorageEnv & {
  readonly DATABASE_URL?: string | undefined;
};

type OriginEnv = { readonly DRAFTBOX_ORIGIN?: string | undefined };

function parseStorage(env: StorageEnv): Result<S3Settings, S3SettingsError> {
  return parseS3Settings({
    endpoint: env.DRAFTBOX_STORAGE_ENDPOINT,
    internalEndpoint: env.DRAFTBOX_STORAGE_INTERNAL_ENDPOINT,
    region: env.DRAFTBOX_STORAGE_REGION,
    bucket: env.DRAFTBOX_STORAGE_BUCKET,
    accessKeyId: env.DRAFTBOX_STORAGE_ACCESS_KEY_ID,
    secretAccessKey: env.DRAFTBOX_STORAGE_SECRET_ACCESS_KEY,
  });
}

function parseOrigin(
  env: OriginEnv,
): Result<Origin, "missing-origin" | "invalid-origin"> {
  const { DRAFTBOX_ORIGIN: origin } = env;
  if (origin === undefined) return { ok: false, error: "missing-origin" };
  if (!isOrigin(origin)) return { ok: false, error: "invalid-origin" };
  return { ok: true, value: origin };
}

export function parseSweepConfig(
  env: KeptEnv,
): Result<SweepConfig, DatabaseUrlError | S3SettingsError> {
  const database = parseDatabaseUrl(env.DATABASE_URL);
  if (!database.ok) return database;
  const storage = parseStorage(env);
  if (!storage.ok) return storage;
  return {
    ok: true,
    value: { database: database.value, storage: storage.value },
  };
}

export function parseCaptureConfig(
  env: KeptEnv & { readonly DRAFTBOX_CAMERA?: string | undefined },
): Result<
  CaptureConfig,
  DatabaseUrlError | S3SettingsError | CameraOriginError
> {
  const kept = parseSweepConfig(env);
  if (!kept.ok) return kept;
  const camera = parseCameraOrigin(env.DRAFTBOX_CAMERA);
  if (!camera.ok) return camera;
  return { ok: true, value: { ...kept.value, camera: camera.value } };
}

// What letting the pages send files to the storage needs of what an
// installation decides: where the pages are, and where the files go.
export function parseUploadsConfig(
  env: StorageEnv & OriginEnv,
): Result<
  { readonly origin: Origin; readonly storage: S3Settings },
  "missing-origin" | "invalid-origin" | S3SettingsError
> {
  const origin = parseOrigin(env);
  if (!origin.ok) return origin;
  const storage = parseStorage(env);
  if (!storage.ok) return storage;
  return { ok: true, value: { origin: origin.value, storage: storage.value } };
}

// DRAFTBOX_CREATORS lists e-mail addresses, separated by commas.
// DRAFTBOX_PUBLIC_LINKS is on or off, and off unless set: what is public is
// for whoever runs the installation to answer for, so they decide of it.
export function parseConfig(
  env: KeptEnv &
    OriginEnv & {
      readonly DRAFTBOX_PROTOTYPES_DOMAIN?: string | undefined;
      readonly DRAFTBOX_CREATORS?: string | undefined;
      readonly DRAFTBOX_PUBLIC_LINKS?: string | undefined;
      readonly DRAFTBOX_OIDC_ISSUER?: string | undefined;
      readonly DRAFTBOX_OIDC_CLIENT_ID?: string | undefined;
      readonly DRAFTBOX_OIDC_CLIENT_SECRET?: string | undefined;
      readonly DRAFTBOX_PUBLISHER?: string | undefined;
      readonly DRAFTBOX_CONTACT?: string | undefined;
      readonly DRAFTBOX_PRIVACY_EN?: string | undefined;
      readonly DRAFTBOX_PRIVACY_FR?: string | undefined;
    },
): Result<Config, ConfigError> {
  const { DRAFTBOX_PROTOTYPES_DOMAIN: domain, DRAFTBOX_CREATORS: list } = env;
  const parsed = parseOrigin(env);
  if (!parsed.ok) return parsed;
  const origin = parsed.value;
  if (domain === undefined) {
    return { ok: false, error: "missing-prototypes-domain" };
  }
  if (!isHostName(domain) || !hasRoomForPrototypes(domain)) {
    return { ok: false, error: "invalid-prototypes-domain" };
  }
  if (overlaps(origin, domain)) {
    return { ok: false, error: "overlapping-prototypes-domain" };
  }
  if (list === undefined) return { ok: false, error: "missing-creators" };
  const creators = parseCreators(list);
  if (creators === undefined) return { ok: false, error: "invalid-creators" };
  const publicLinks = SWITCH.get(env.DRAFTBOX_PUBLIC_LINKS);
  if (publicLinks === undefined) {
    return { ok: false, error: "invalid-public-links" };
  }
  const kept = parseSweepConfig(env);
  if (!kept.ok) return kept;
  const identity = parseOidcSettings({
    issuer: env.DRAFTBOX_OIDC_ISSUER,
    clientId: env.DRAFTBOX_OIDC_CLIENT_ID,
    clientSecret: env.DRAFTBOX_OIDC_CLIENT_SECRET,
    redirectUri: `${origin}${SIGN_IN_RETURN}`,
  });
  if (!identity.ok) return identity;
  const privacy = parsePrivacySettings({
    publisher: env.DRAFTBOX_PUBLISHER,
    contact: env.DRAFTBOX_CONTACT,
    en: env.DRAFTBOX_PRIVACY_EN,
    fr: env.DRAFTBOX_PRIVACY_FR,
  });
  if (!privacy.ok) return privacy;
  return {
    ok: true,
    value: {
      origin,
      prototypesDomain: domain,
      creators,
      publicLinks,
      ...kept.value,
      identity: identity.value,
      privacy: privacy.value,
    },
  };
}

const SECONDS = /^(0|[1-9][0-9]{0,2})$/;
const LONGEST_DRAIN = 300;

// How long the server goes on answering once it is told to stop, while it
// says that it cannot serve, in milliseconds: none unless told otherwise.
// DRAFTBOX_DRAIN_SECONDS is what an installation gives whatever routes
// requests to it to stop doing so, which takes Kubernetes a few seconds.
export function parseDrain(env: {
  readonly DRAFTBOX_DRAIN_SECONDS?: string | undefined;
}): Result<number, "invalid-drain"> {
  const { DRAFTBOX_DRAIN_SECONDS: seconds = "0" } = env;
  if (!SECONDS.test(seconds) || Number(seconds) > LONGEST_DRAIN) {
    return { ok: false, error: "invalid-drain" };
  }
  return { ok: true, value: Number(seconds) * 1000 };
}
