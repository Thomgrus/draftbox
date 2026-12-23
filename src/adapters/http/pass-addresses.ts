import type { PassChallenge, PassCode } from "../../domain/pass.ts";
import { type PrototypeId, RESERVED_FOLDER } from "../../domain/prototype.ts";

// Where the application is asked for a pass, under its origin.
export const PASS = "/pass";

// Where a browser brings its pass back, at the address of a prototype.
export const PASS_RETURN = `/${RESERVED_FOLDER}/pass`;

// The value a query gives a name once, or what parses to nothing when it
// gives none or several.
export function only(query: URLSearchParams, name: string): string {
  return query.getAll(name).join(",");
}

// Where a browser that came to a prototype without a session goes for a
// pass.
export function passRequest(
  origin: string,
  prototypeId: PrototypeId,
  challenge: PassChallenge,
): string {
  const url = new URL(PASS, origin);
  url.searchParams.set("prototype", prototypeId);
  url.searchParams.set("challenge", challenge);
  return url.href;
}

// Where a browser brings a pass back: the prototype's subdomain of domain,
// reached the way the application is at origin, scheme and port.
export function passReturn(
  origin: string,
  domain: string,
  prototypeId: PrototypeId,
  code: PassCode,
): string {
  const url = new URL(PASS_RETURN, origin);
  url.hostname = `${prototypeId}.${domain}`;
  url.searchParams.set("code", code);
  return url.href;
}
