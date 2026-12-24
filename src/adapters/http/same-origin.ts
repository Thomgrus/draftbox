const SAFE_METHODS = new Set(["GET", "HEAD"]);

// Whether a request may change something, as far as where it comes from
// tells. A page of another origin, a prototype for one, can make the
// browser send a request along with the session. It cannot choose these
// headers: the origin a request names, and where a browser says it comes
// from. Hono's own check is not used: it lets a JSON body through and is
// content with either header.
export function mayChange(request: Request, origin: string): boolean {
  const from = request.headers.get("sec-fetch-site");
  const same =
    request.headers.get("origin") === origin &&
    (from === null || from === "same-origin");
  return SAFE_METHODS.has(request.method) || same;
}
