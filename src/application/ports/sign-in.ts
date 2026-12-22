import type { Brand } from "../../domain/brand.ts";
import type { Result } from "../../domain/result.ts";

// What a browser keeps between leaving to sign in and coming back, so that
// only the browser that left can finish. The identity provider that makes
// it is the only one to know what is inside.
export type SignInTransaction = Brand<string, "SignInTransaction">;

const FORMAT = /^[A-Za-z0-9._-]{1,512}$/;

function isSignInTransaction(input: string): input is SignInTransaction {
  return FORMAT.test(input);
}

export function parseSignInTransaction(
  input: string,
): Result<SignInTransaction, "invalid-sign-in-transaction"> {
  return isSignInTransaction(input)
    ? { ok: true, value: input }
    : { ok: false, error: "invalid-sign-in-transaction" };
}

export type SignInStart = {
  // Where the browser goes for someone to prove who they are.
  readonly url: string;
  readonly transaction: SignInTransaction;
};
