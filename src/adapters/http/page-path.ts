import type { Brand } from "../../domain/brand.ts";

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

// Where the page is. Under the origin, what starts with a slash is a path
// of this host and leads nowhere else, whatever it holds.
export function pageAt(origin: string, page: PagePath): string {
  return `${origin}${page}`;
}
