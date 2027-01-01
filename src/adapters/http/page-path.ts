import type { AccountAsked } from "../../application/ports/sign-in.ts";
import type { Brand } from "../../domain/brand.ts";
import { only } from "./pass-addresses.ts";
import { CHOOSE_ACCOUNT } from "./sign-in-addresses.ts";

// A page of the application to go back to: a path and a query as a URL
// spells them, short enough for a cookie to hold.
export type PagePath = Brand<string, "PagePath">;

// Starts with a slash, and holds nothing that would end a header or start
// another.
const FORMAT = /^\/[\x21-\x7e]{0,1023}$/;

function isPagePath(input: string): input is PagePath {
  return FORMAT.test(input);
}

// What reads as a page, or undefined.
export function pagePathOf(input: string): PagePath | undefined {
  return isPagePath(input) ? input : undefined;
}

// The page someone signs in to come to. It never goes without the account
// that is asked for: who tries again to change theirs would otherwise be
// signed in again as the same one, with no question.
export type PageWanted = {
  readonly page: PagePath;
  readonly account: AccountAsked;
};

// The page a query says someone wants, if it says one.
export function pageWantedIn(query: URLSearchParams): PageWanted | undefined {
  const page = pagePathOf(only(query, "return"));
  const account = query.has(CHOOSE_ACCOUNT) ? "chosen" : "any";
  return page && { page, account };
}

// Where the page is. Under the origin, what starts with a slash is a path
// of this host and leads nowhere else, whatever it holds.
export function pageAt(origin: string, page: PagePath): string {
  return `${origin}${page}`;
}
