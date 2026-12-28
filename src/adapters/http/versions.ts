import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import type { Upload } from "../../application/ports/upload.ts";
import type { Actor } from "../../domain/agent.ts";
import { LIMITS } from "../../domain/limits.ts";
import type { PrototypeId } from "../../domain/prototype.ts";
import type { PrototypeVersion, VersionFile } from "../../domain/version.ts";
import { type JsonRequest, jsonInput } from "./inputs.ts";
import { answer, failure, problem } from "./json-answers.ts";
import type { UseCases } from "./statuses.ts";

// The two calls that publish a version, prepare then publish, whoever
// makes them and however they tell who they are.

// The longest manifest a version may have: each character of a path takes
// three bytes at most, and the rest of a file's entry is well under 256.
const MAX_BODY_SIZE =
  LIMITS.filesPerVersion * (3 * LIMITS.prototypeFilePathLength + 256);

// Refuses a request longer than any manifest.
export const manifestLimit = () =>
  bodyLimit({
    maxSize: MAX_BODY_SIZE,
    onError: () => problem(413, "request-too-large"),
  });

const VersionInput = z.object({
  files: z.array(
    z.object({ path: z.string(), hash: z.string(), size: z.number() }),
  ),
});

function contentBody({ hash, size }: VersionFile) {
  return { hash, size };
}

function uploadBody({ content, target }: Upload) {
  const { url, method, headers } = target;
  return { ...contentBody(content), upload: { url, method, headers } };
}

function versionBody(version: PrototypeVersion) {
  return {
    prototype: version.prototypeId,
    number: version.number,
    createdAt: version.createdAt.toISOString(),
    files: [...version.files].map(([path, file]) => ({
      path,
      ...contentBody(file),
    })),
  };
}

// Who asks, and for which prototype.
type Asked = {
  readonly actor: Actor<"publish">;
  readonly prototypeId: PrototypeId;
};

export function versionCalls(
  deps: Pick<UseCases, "prepareVersion" | "publishVersion">,
) {
  return {
    async prepare(request: JsonRequest, asked: Asked) {
      const body = await jsonInput(request, VersionInput);
      if (body === undefined) return problem(400, "invalid-request");
      const prepared = await deps.prepareVersion.execute({ ...asked, ...body });
      return prepared.ok
        ? answer(200, { missing: prepared.value.map(uploadBody) })
        : failure(prepared.error);
    },
    async publish(request: JsonRequest, asked: Asked) {
      const body = await jsonInput(request, VersionInput);
      if (body === undefined) return problem(400, "invalid-request");
      const published = await deps.publishVersion.execute({
        ...asked,
        ...body,
      });
      return published.ok
        ? answer(200, versionBody(published.value))
        : failure(published.error);
    },
  };
}
