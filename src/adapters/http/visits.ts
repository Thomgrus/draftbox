import { type PrototypeId, parsePrototypeId } from "../../domain/prototype.ts";
import { type PagePath, pagePathOf } from "./page-path.ts";
import { only } from "./pass-addresses.ts";
import { FAILED, UNFINISHED, VISITS, visitPath } from "./ui/routes.ts";

// Whether someone is going to the address: following a link or typing it,
// not a page loading a part of itself or a script asking. Only a browser
// that says so is believed.
export function isVisit(request: Request): boolean {
  return (
    request.method === "GET" &&
    request.headers.get("sec-fetch-mode") === "navigate" &&
    request.headers.get("sec-fetch-dest") === "document"
  );
}

// Where someone was going: the site of a prototype, or a page of the
// application.
export type Goal =
  { readonly prototypeId: PrototypeId } | { readonly page: PagePath };

// Why someone does not get where they were going, which is also the page
// that tells them.
type Stop =
  // Whatever keeps them from it: the page is the same, and so says nothing
  // of what exists. Without a prototype when the address can name none.
  | {
      readonly why: "nothing-to-open";
      readonly prototypeId: PrototypeId | undefined;
    }
  // They did not get through signing in, or something broke. Trying again
  // may do.
  | {
      readonly why: "unfinished" | "failed";
      readonly goal: Goal | undefined;
    };

// A request that is not given what it asks for. It cannot be made without
// what tells someone why: status is for what is no visit.
export type Refusal = {
  readonly status: 400 | 401 | 403 | 404 | 500;
  readonly stop: Stop;
  // The cookie that a visit has the browser forget, if any.
  readonly forget?: string;
};

function goalQuery(goal: Goal | undefined): string {
  if (goal === undefined) return "";
  return `?${new URLSearchParams(
    "prototypeId" in goal
      ? { prototype: goal.prototypeId }
      : { return: goal.page },
  )}`;
}

// The goal that the address of a page tells of, if it tells of one.
export function goalIn(query: URLSearchParams): Goal | undefined {
  const prototypeId = parsePrototypeId(only(query, "prototype"));
  if (prototypeId.ok) return { prototypeId: prototypeId.value };
  const page = pagePathOf(only(query, "return"));
  return page && { page };
}

function pageOf(stop: Stop): string {
  if (stop.why === "nothing-to-open") {
    return stop.prototypeId === undefined
      ? VISITS
      : visitPath(stop.prototypeId);
  }
  const page = stop.why === "failed" ? FAILED : UNFINISHED;
  return `${page}${goalQuery(stop.goal)}`;
}

// Answers a request that is refused. Someone who visits is sent to a page of
// the application, at origin, and never shown one at the address of a
// prototype: that origin belongs to whoever wrote the prototype, whose
// scripts could open the page and read there who is signed in.
export function refuse(
  request: Request,
  origin: string,
  { status, stop, forget }: Refusal,
): Response {
  if (!isVisit(request)) return new Response(null, { status });
  return new Response(null, {
    status: 303,
    headers: {
      location: `${origin}${pageOf(stop)}`,
      "cache-control": "no-store",
      ...(forget !== undefined && { "set-cookie": forget }),
    },
  });
}
