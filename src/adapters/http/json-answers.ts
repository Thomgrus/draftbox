import type { ReadCodes } from "../../browser/contract.ts";
import {
  type ErrorOf,
  STATUS,
  type UseCaseError,
  type UseCases,
} from "./statuses.ts";

// How the application answers in JSON, wherever a program calls it.

// What the adapter answers a call about versions with by itself, before
// its use case is asked anything: nothing is stored.
type VersionRequestError =
  | "invalid-request"
  | "unauthenticated"
  | "cross-origin"
  | "not-found"
  | "request-too-large"
  | "too-many-calls";

// What the adapter answers with by itself. internal-error may come once
// a use case has stored something.
type RequestError = VersionRequestError | "invalid-email" | "internal-error";

const HEADERS = { "cache-control": "no-store" };

export function answer(
  status: number,
  body: unknown,
  type = "application/json",
) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...HEADERS, "content-type": type },
  });
}

export function done(headers: Readonly<Record<string, string>> = {}) {
  return new Response(null, {
    status: 204,
    headers: { ...HEADERS, ...headers },
  });
}

// The codes that what publishes a version reads of the two calls it makes:
// one that a call cannot answer with before it stores anything fails to
// compile.
type Read<
  Codes extends {
    readonly prepare: ErrorOf<UseCases["prepareVersion"]> | VersionRequestError;
    readonly publish: ErrorOf<UseCases["publishVersion"]> | VersionRequestError;
  },
> = Codes[keyof Codes];

type Code = UseCaseError | RequestError | Read<ReadCodes>;

// In the format of RFC 9457, where code is a member of our own.
export function problem(status: number, code: Code) {
  return answer(status, { status, code }, "application/problem+json");
}

export function failure(error: UseCaseError) {
  return problem(STATUS[error], error);
}
