import type { Email } from "../../domain/email.ts";

// Who sends the request, or undefined when it carries no valid session.
export type Authenticate = (request: Request) => Promise<Email | undefined>;
