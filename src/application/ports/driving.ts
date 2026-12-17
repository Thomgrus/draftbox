import type { Email } from "../../domain/email.ts";
import type { Result } from "../../domain/result.ts";
import type { Space } from "../../domain/space.ts";

export interface CreateSpace {
  execute(command: {
    readonly actor: Email;
    readonly name: string;
  }): Promise<
    Result<Space, "creator-not-allowed" | "invalid-space-name" | "slug-taken">
  >;
}
