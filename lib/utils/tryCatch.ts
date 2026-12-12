/** Результат промиса без try/catch у вызывающего: либо data, либо error. */
export type Settled<T, E = Error> =
  | { data: T; error: null }
  | { data: null; error: E };

export default function tryCatch<T, E = Error>(
  promise: Promise<T>,
): Promise<Settled<T, E>> {
  return promise.then(
    (data) => ({ data, error: null }),
    (error: unknown) => ({ data: null, error: error as E }),
  );
}
