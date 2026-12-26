import { isIP } from "node:net";
import type { Result } from "../../domain/result.ts";

// Where the server listens, and what it shows of itself when it speaks
// over an encrypted connection of its own.
export type ListenSettings = {
  // The address of this machine it listens on.
  readonly host: string;
  readonly port: number;
  // The files of its certificate and of the key that goes with it. Without
  // them it speaks in the clear, to something in front of it that
  // encrypts.
  readonly tls?: { readonly cert: string; readonly key: string };
};

// Only this machine reaches the server unless told otherwise.
const LOOPBACK = "127.0.0.1";

const PORT = /^[1-9][0-9]{0,4}$/;
const HIGHEST_PORT = 65535;

type ListenSettingsError =
  "invalid-host" | "missing-port" | "invalid-port" | "incomplete-tls-settings";

// DRAFTBOX_TLS_CERT and DRAFTBOX_TLS_KEY name files, and go together.
export function parseListenSettings(env: {
  readonly HOST?: string | undefined;
  readonly PORT?: string | undefined;
  readonly DRAFTBOX_TLS_CERT?: string | undefined;
  readonly DRAFTBOX_TLS_KEY?: string | undefined;
}): Result<ListenSettings, ListenSettingsError> {
  const { HOST: host = LOOPBACK, PORT: port } = env;
  const { DRAFTBOX_TLS_CERT: cert, DRAFTBOX_TLS_KEY: key } = env;
  // An address and no name: an empty one would mean every address of this
  // machine.
  if (isIP(host) === 0) return { ok: false, error: "invalid-host" };
  if (port === undefined) return { ok: false, error: "missing-port" };
  if (!PORT.test(port) || Number(port) > HIGHEST_PORT) {
    return { ok: false, error: "invalid-port" };
  }
  if (cert === undefined && key === undefined) {
    return { ok: true, value: { host, port: Number(port) } };
  }
  if (cert === undefined || key === undefined) {
    return { ok: false, error: "incomplete-tls-settings" };
  }
  return { ok: true, value: { host, port: Number(port), tls: { cert, key } } };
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
