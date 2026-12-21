import { createHash, randomBytes } from "node:crypto";
import type { SessionTokens } from "../../application/ports/driven.ts";
import { parseSessionId, parseSessionToken } from "../../domain/session.ts";
import { drawn } from "./drawn.ts";

const TOKEN_BYTES = 32;

export const randomSessionTokens: SessionTokens = {
  draw: () =>
    drawn(parseSessionToken(randomBytes(TOKEN_BYTES).toString("base64url"))),
  idOf: (token) =>
    drawn(parseSessionId(createHash("sha256").update(token).digest("hex"))),
};
