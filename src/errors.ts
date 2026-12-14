/**
 * OGZ02 — one error type for every refusal.
 *
 * The reader never throws a raw RangeError or returns a half-read map: each refusal is an `OgzError` with a code
 * the tests can assert, one plain sentence, and the byte offset where the file stopped making sense.
 */
export type OgzErrorCode =
  | "not-ogz"
  | "gzip"
  | "too-big"
  | "newer-version"
  | "old-version"
  | "bad-header"
  | "bad-var"
  | "bad-cube"
  | "bad-entity"
  | "bad-vslots"
  | "bad-blendmap"
  | "bad-pvs"
  | "truncated";

export class OgzError extends Error {
  readonly code: OgzErrorCode;
  readonly offset: number | undefined;

  constructor(code: OgzErrorCode, message: string, offset?: number) {
    super(offset === undefined ? message : `${message} (byte ${offset})`);
    this.name = "OgzError";
    this.code = code;
    this.offset = offset;
  }
}

/** A sentence for the user, without the class name or the stack. */
export function ogzSentence(error: unknown): string {
  if (error instanceof OgzError) return error.message;
  if (error instanceof Error) return error.message;
  return String(error);
}
