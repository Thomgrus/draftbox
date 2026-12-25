import type { PassChallenge, PassTicket } from "../../domain/pass.ts";
import { type PrototypeId, RESERVED_FOLDER } from "../../domain/prototype.ts";

// Where the application is asked for a pass, under its origin.
export const PASS = "/pass";

// Where a browser brings its pass back, at the address of a prototype.
export const PASS_RETURN = `/${RESERVED_FOLDER}/pass`;

// The value a query gives a name once, or what parses to nothing when it
// gives none or several: no value that parses holds a line break.
export function only(query: URLSearchParams, name: string): string {
  return query.getAll(name).join("\n");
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

// The origin of a host that is reached the way the application is at
// origin, scheme and port. What a request tells of these depends on what
// stands in front of the application.
export function originAt(origin: string, hostname: string): string {
  const url = new URL(origin);
  url.hostname = hostname;
  return url.origin;
}

// Where a browser brings a pass back, at the prototype's subdomain of
// domain.
export function passReturn(
  origin: string,
  domain: string,
  prototypeId: PrototypeId,
  ticket: PassTicket,
): string {
  const url = new URL(
    PASS_RETURN,
    originAt(origin, `${prototypeId}.${domain}`),
  );
  url.searchParams.set("ticket", ticket);
  return url.href;
}
