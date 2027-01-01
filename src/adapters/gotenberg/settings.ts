import type { Brand } from "../../domain/brand.ts";
import type { Result } from "../../domain/result.ts";

// Where the camera answers, as a URL spells an origin. In the clear: it is
// next to what asks it, on a network that the two have to themselves, or it
// would not reach back what it is to picture.
export type CameraOrigin = Brand<string, "CameraOrigin">;

function isCameraOrigin(input: string): input is CameraOrigin {
  if (!URL.canParse(input)) return false;
  const { origin, protocol } = new URL(input);
  return origin === input && protocol === "http:";
}

export type CameraOriginError = "missing-camera" | "invalid-camera";

export function parseCameraOrigin(
  input: string | undefined,
): Result<CameraOrigin, CameraOriginError> {
  if (input === undefined) return { ok: false, error: "missing-camera" };
  return isCameraOrigin(input)
    ? { ok: true, value: input }
    : { ok: false, error: "invalid-camera" };
}
