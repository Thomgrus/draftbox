export type Result<T, E extends string> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

// Goes on with the value of a result, or stops at its error.
export async function andThen<T, U, E extends string, F extends string>(
  result: Result<T, E>,
  next: (value: T) => Promise<Result<U, F>>,
): Promise<Result<U, E | F>> {
  return result.ok ? next(result.value) : result;
}
