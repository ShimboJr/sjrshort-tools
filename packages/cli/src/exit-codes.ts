import { isSjrApiError, type SjrApiErrorKind } from "@sjrshort/api-client";

/**
 * Stable CI-friendly exit codes for `sjrshort`:
 * - 0: Success
 * - 1: General / unexpected / server error
 * - 2: Usage / invalid arguments / configuration error
 * - 3: Authentication or permission error (missing/invalid API key, insufficient scope)
 * - 4: Rate limit or workspace plan limit reached
 * - 5: Network or timeout error
 * - 6: Validation / unsafe URL / conflict error
 */
export const EXIT_CODES = {
  SUCCESS: 0,
  GENERAL_ERROR: 1,
  USAGE_ERROR: 2,
  AUTH_ERROR: 3,
  LIMIT_ERROR: 4,
  NETWORK_ERROR: 5,
  VALIDATION_ERROR: 6,
} as const;

export type ExitCode = (typeof EXIT_CODES)[keyof typeof EXIT_CODES];

export class CliUsageError extends Error {
  readonly exitCode: ExitCode;
  readonly code: string;

  constructor(
    message: string,
    exitCode: ExitCode = EXIT_CODES.USAGE_ERROR,
    code = "USAGE_ERROR",
  ) {
    super(message);
    this.name = "CliUsageError";
    this.exitCode = exitCode;
    this.code = code;
  }
}

export function exitCodeForApiErrorKind(kind: SjrApiErrorKind): ExitCode {
  switch (kind) {
    case "auth":
    case "forbidden":
      return EXIT_CODES.AUTH_ERROR;
    case "rate_limited":
    case "plan_limit":
      return EXIT_CODES.LIMIT_ERROR;
    case "network":
    case "timeout":
      return EXIT_CODES.NETWORK_ERROR;
    case "validation":
    case "unsafe_url":
    case "conflict":
      return EXIT_CODES.VALIDATION_ERROR;
    case "not_found":
    case "server":
    case "unknown":
    default:
      return EXIT_CODES.GENERAL_ERROR;
  }
}

export function resolveExitCode(err: unknown): ExitCode {
  if (err instanceof CliUsageError) return err.exitCode;
  if (isSjrApiError(err)) return exitCodeForApiErrorKind(err.kind);
  return EXIT_CODES.GENERAL_ERROR;
}
