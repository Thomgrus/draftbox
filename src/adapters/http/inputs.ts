import { z } from "zod";

// What creating a space takes, whether it comes as JSON or from a form.
export const SpaceInput = z.object({ name: z.string() });

// What adding a prototype takes, whether it comes as JSON or from a form.
export const PrototypeInput = z.object({ label: z.string() });
