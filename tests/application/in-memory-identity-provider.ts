import { randomUUID } from "node:crypto";
import type { IdentityProvider } from "../../src/application/ports/driven.ts";
import { parseSignInTransaction } from "../../src/application/ports/sign-in.ts";
import { parseEmail } from "../../src/domain/email.ts";
import type { SignInWorld } from "../contracts/identity-provider.ts";
import { unwrap } from "../unwrap.ts";

const REFUSED = { ok: false, error: "sign-in-refused" } as const;
const BACK = "https://draftbox.example/sign-in/callback";

// An identity provider that lives in memory, with the browser's side of it.
export function inMemoryIdentityProvider(): SignInWorld {
  const proofs = new Map<string, { email?: string; verified: boolean }>();
  const provider: IdentityProvider = {
    async begin() {
      const state = randomUUID();
      return {
        url: `memory:sign-in?state=${state}`,
        transaction: unwrap(parseSignInTransaction(state)),
      };
    },
    async finish(returnedTo, transaction) {
      const returned = new URL(returnedTo).searchParams;
      const proof = proofs.get(returned.get("code") ?? "");
      proofs.delete(returned.get("code") ?? "");
      if (returned.get("state") !== transaction) return REFUSED;
      if (proof === undefined || !proof.verified) return REFUSED;
      const email = parseEmail(proof.email ?? "");
      return email.ok ? email : REFUSED;
    },
  };
  return {
    provider,
    async prove(url, as) {
      const state = new URL(url).searchParams.get("state");
      const code = randomUUID();
      proofs.set(code, { verified: true, ...as });
      return `${BACK}?state=${state}&code=${code}`;
    },
    async decline(url) {
      const state = new URL(url).searchParams.get("state");
      return `${BACK}?state=${state}&error=access_denied`;
    },
  };
}
