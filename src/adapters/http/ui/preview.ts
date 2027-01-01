import type { Context } from "hono";
import type {
  ResolveSession,
  ShowPreview,
} from "../../../application/ports/driving.ts";
import { parsePrototypeId } from "../../../domain/prototype.ts";
import { parseSpaceSlug } from "../../../domain/space.ts";
import { signedIn } from "../session-cookie.ts";
import { hasAlready } from "../site-answer.ts";
import type { PROTOTYPE_PREVIEW } from "./routes.ts";

// Answers with a picture that the pages show of a prototype. It is no page:
// whoever may not see one, and whoever asks for one that is not there, is
// answered the same, with nothing.
export function preview(deps: {
  readonly resolveSession: ResolveSession;
  readonly showPreview: ShowPreview;
  // Told each error that a request ends on without an answer of its own.
  readonly report: (error: unknown) => void;
}) {
  type Asked = Context<object, typeof PROTOTYPE_PREVIEW>;
  async function answer(c: Asked) {
    // A browser may keep a picture, but asks again before each use, since who
    // sees it and which version is the latest both change.
    c.header("cache-control", "private, no-cache");
    const nothing = () => c.body(null, 404);
    const viewer = await signedIn(c.req.raw, deps.resolveSession);
    const space = parseSpaceSlug(c.req.param("slug"));
    const id = parsePrototypeId(c.req.param("id"));
    if (viewer === undefined || !space.ok || !id.ok) return nothing();
    const shown = await deps.showPreview.execute({
      viewer,
      space: space.value,
      prototypeId: id.value,
    });
    if (shown === undefined) return nothing();
    // A version has one picture at most.
    const etag = `"${shown.number}"`;
    if (hasAlready(c.req.raw, etag)) return c.body(null, 304, { etag });
    const picture = await shown.picture();
    return picture === undefined
      ? nothing()
      : c.body(picture, 200, { "content-type": "image/webp", etag });
  }
  return (c: Asked) =>
    answer(c).catch((error: unknown) => {
      deps.report(error);
      return c.body(null, 500);
    });
}
