export const DEFAULT_BASE_URL = "https://sjrshort.com";

const LOCALHOST_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
const API_KEY_PATTERN = /\bsjr_(?:live|test)_[A-Za-z0-9_-]{8,}\b/g;
const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}\b/gi;

export class BaseUrlValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BaseUrlValidationError";
  }
}

/**
 * Validates and normalizes the SJr Short API base URL.
 * Allows `https://` everywhere and `http://` ONLY for local development hosts.
 */
export function validateBaseUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new BaseUrlValidationError(
      `SJR_BASE_URL must be a valid URL (default: ${DEFAULT_BASE_URL}).`,
    );
  }

  if (parsed.username || parsed.password) {
    throw new BaseUrlValidationError(
      "SJR_BASE_URL must not contain embedded credentials.",
    );
  }

  const hostname = parsed.hostname.toLowerCase();
  const isLocal = LOCALHOST_HOSTS.has(hostname);

  if (parsed.protocol === "https:") {
    // Always allowed
  } else if (parsed.protocol === "http:" && isLocal) {
    // Allowed for localhost development only
  } else {
    throw new BaseUrlValidationError(
      "SJR_BASE_URL must use https:// (http:// is permitted only for localhost development).",
    );
  }

  return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, "");
}

/**
 * Redacts the active API key, any SJr Short API key pattern (`sjr_live_*`/`sjr_test_*`),
 * and any Bearer authorization token from errors, debug logs, or serialized output.
 */
export function redactSecrets(input: string, apiKey?: string): string {
  let out = input;
  if (apiKey && apiKey.length >= 6) {
    out = out.split(apiKey).join("[REDACTED_API_KEY]");
  }
  out = out.replace(API_KEY_PATTERN, "[REDACTED_API_KEY]");
  out = out.replace(BEARER_PATTERN, "Bearer [REDACTED_API_KEY]");
  return out;
}
