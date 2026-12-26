import type { AccessTarget } from "../../domain/access.ts";
import { parsePrototypeId } from "../../domain/prototype.ts";

// What an access is given to or taken back from, as a request names it.
export const WHOLE_SPACE: AccessTarget = { scope: "space" };

// undefined when id is not one of a prototype.
export function prototypeTarget(
  id: string,
): Extract<AccessTarget, { scope: "prototype" }> | undefined {
  const prototypeId = parsePrototypeId(id);
  return prototypeId.ok
    ? { scope: "prototype", prototypeId: prototypeId.value }
    : undefined;
}
