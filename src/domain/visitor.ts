import type { Email } from "./email.ts";

// Who comes to the address of a prototype: a person who signed in, or
// anyone, of whom nothing is known.
export type Visitor =
  | { readonly kind: "person"; readonly email: Email }
  | { readonly kind: "anyone" };
