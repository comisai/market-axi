// The closed set of error codes, and the words for each. Every refusal names
// what to do next. market-axi never retries a refusal with another identity,
// another session or another address: when Yahoo says stop, it stops.

export type ErrorCode =
  | 'usage'
  | 'not_found'
  | 'no_data'
  | 'rejected'
  | 'rate_limited'
  | 'session_refused'
  | 'consent_required'
  | 'refused'
  | 'shape_changed'
  | 'yahoo_error'
  | 'unreachable'
  | 'check_failed'
  | 'output_too_large'
  | 'file_error'
  | 'internal_error';

export type ErrorFields = Record<string, string | number>;

export class AxiError extends Error {
  readonly code: ErrorCode;
  readonly fields: ErrorFields;
  /** Structured detail printed after the fields, such as a failed check's steps. */
  readonly detail: Record<string, unknown> | undefined;

  constructor(
    code: ErrorCode,
    message: string,
    fields: ErrorFields = {},
    detail?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'AxiError';
    this.code = code;
    this.fields = fields;
    this.detail = detail;
  }

  get exitCode(): 1 | 2 {
    return this.code === 'usage' ? 2 : 1;
  }
}

export const usage = (message: string): AxiError =>
  new AxiError('usage', message);
