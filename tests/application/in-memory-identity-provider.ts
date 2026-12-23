import { randomUUID } from "node:crypto";
import type { IdentityProvider } from "../../src/application/ports/driven.ts";
import { parseSignInTransaction } from "../../src/application/ports/sign-in.ts";
import { parseEmail } from "../../src/domain/email.ts";
import type { SignInWorld } from "../contracts/identity-provider.ts";
import { unwrap } from "../unwrap.ts";

const REFUSED = { ok: false, error: "sign-in-refused" } as const;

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
    async finish(returned, transaction) {
      if (returned.get("state") !== transaction) return REFUSED;
      const code = returned.getAll("code").join(" ");
      const proof = proofs.get(code);
      proofs.delete(code);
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
      return new URLSearchParams({ state: state ?? "", code });
    },
    async decline(url) {
      const state = new URL(url).searchParams.get("state");
      return new URLSearchParams({
        state: state ?? "",
        error: "access_denied",
      });
    },
  };
}
