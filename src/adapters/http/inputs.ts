import { z } from "zod";

// What creating a space takes, whether it comes as JSON or from a form.
export const SpaceInput = z.object({ name: z.string() });

// What adding a prototype takes, whether it comes as JSON or from a form.
export const PrototypeInput = z.object({ label: z.string() });

export type JsonRequest = { json(): Promise<unknown> };

// What the body of a request says, or undefined when it is no JSON or not
// of that shape.
export async function jsonInput<Schema extends z.ZodType>(
  request: JsonRequest,
  schema: Schema,
): Promise<z.infer<Schema> | undefined> {
  const body = await request.json().catch(() => undefined);
  const parsed = schema.safeParse(body);
  return parsed.success ? parsed.data : undefined;
}
