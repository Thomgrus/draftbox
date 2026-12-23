import { createHash, randomBytes } from "node:crypto";
import type {
  PrototypeSessionTokens,
  SessionTokens,
} from "../../application/ports/driven.ts";
import type { Result } from "../../domain/result.ts";
import {
  parsePrototypeSessionId,
  parsePrototypeSessionToken,
  parseSessionId,
  parseSessionToken,
} from "../../domain/session.ts";
import { drawn } from "./drawn.ts";

const TOKEN_BYTES = 32;

function random<Token extends string, Id>(
  parseToken: (input: string) => Result<Token, string>,
  parseId: (input: string) => Result<Id, string>,
) {
  return {
    draw: () =>
      drawn(parseToken(randomBytes(TOKEN_BYTES).toString("base64url"))),
    idOf: (token: Token) =>
      drawn(parseId(createHash("sha256").update(token).digest("hex"))),
  };
}

export const randomSessionTokens: SessionTokens = random(
  parseSessionToken,
  parseSessionId,
);

export const randomPrototypeSessionTokens: PrototypeSessionTokens = random(
  parsePrototypeSessionToken,
  parsePrototypeSessionId,
);
