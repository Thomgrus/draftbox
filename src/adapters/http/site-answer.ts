import type { ServedContent } from "../../application/ports/site.ts";

// The path that a URL asks of a site, as the site takes it. undefined when
// it is no spelling of a path.
export function sitePath(url: URL): string | undefined {
  try {
    return decodeURIComponent(url.pathname.slice(1));
  } catch {
    return undefined;
  }
}

// Whether the browser already has the content, going by its If-None-Match.
export function hasAlready(request: Request, etag: string): boolean {
  const known = request.headers.get("if-none-match");
  if (known === null) return false;
  return known
    .split(",")
    .map((candidate) => candidate.trim())
    .some((tag) => tag === "*" || tag === etag || tag === `W/${etag}`);
}

// What a request is answered when a site has something at its path.
export async function siteAnswer(
  request: Request,
  url: URL,
  served: ServedContent,
): Promise<Response> {
  if (served.kind === "redirect") {
    const to = served.to.split("/").map(encodeURIComponent).join("/");
    const location = `/${to}${url.search}`;
    return new Response(null, { status: 302, headers: { location } });
  }
  const { file, contentType, content } = served;
  const etag = `"${file.hash}"`;
  if (hasAlready(request, etag)) {
    return new Response(null, { status: 304, headers: { etag } });
  }
  return new Response(request.method === "HEAD" ? null : await content(), {
    headers: {
      "content-type": contentType,
      "content-length": String(file.size),
      etag,
    },
  });
}
