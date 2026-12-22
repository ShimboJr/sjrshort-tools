/**
 * Shared, zero-dependency, browser-safe URL normalization & validation utilities
 * used by the browser extension and backend helpers.
 * URL safety and normalization rules:
 * - Only http/https destinations
 * - Reject javascript:, data:, file:, ftp:, chrome:, edge:, about:, moz-extension:, chrome-extension:
 * - Reject credentials in URL (user:pass@)
 * - Reject IP literals & private/loopback hosts
 * - Reject own platform hosts & known third-party shorteners
 * - Reject length > 2048
 */

export const MAX_URL_LENGTH = 2048;

export const KNOWN_SHORTENER_HOSTS = new Set<string>([
  "bit.ly",
  "bitly.com",
  "tinyurl.com",
  "t.co",
  "goo.gl",
  "ow.ly",
  "is.gd",
  "v.gd",
  "buff.ly",
  "rebrand.ly",
  "rb.gy",
  "shorturl.at",
  "cutt.ly",
  "tiny.cc",
  "bl.ink",
  "lnkd.in",
  "soo.gd",
  "s2r.co",
  "clck.ru",
  "short.io",
  "sjrshort.com",
]);

const IPV4_REGEX = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const HOST_LABEL_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const NUMERIC_ONLY_REGEX = /^\d+$/;
const EXPLICIT_SCHEME_REGEX = /^([a-zA-Z][a-zA-Z0-9+.-]*):/;

const LOCAL_EXACT_HOSTS = new Set([
  "localhost",
  "localhost.localdomain",
  "ip6-localhost",
  "ip6-loopback",
  "broadcasthost",
]);

const LOCAL_SUFFIXES = [
  ".localhost",
  ".local",
  ".internal",
  ".localdomain",
  ".home.arpa",
];

const UNSUPPORTED_TAB_PREFIXES = [
  "chrome://",
  "chrome-extension://",
  "edge://",
  "about:",
  "file://",
  "moz-extension://",
  "view-source:",
  "data:",
  "javascript:",
  "devtools://",
  "brave://",
  "opera://",
  "vivaldi://",
];

export type SharedUrlValidationCode =
  | "INVALID_URL"
  | "URL_TOO_LONG"
  | "UNSUPPORTED_SCHEME"
  | "CREDENTIALS_NOT_ALLOWED"
  | "INVALID_HOST"
  | "IP_ADDRESS_NOT_ALLOWED"
  | "PRIVATE_HOST_NOT_ALLOWED"
  | "BLOCKED_HOST";

export type SharedUrlValidationResult =
  | { ok: true; url: string; hostname: string }
  | { ok: false; code: SharedUrlValidationCode; message: string };

function isPrivateOrReservedIpv4(octets: [number, number, number, number]): boolean {
  const [a, b] = octets;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

function isPrivateOrReservedIpv6(rawHost: string): boolean {
  const bare = rawHost.replace(/^\[|\]$/g, "").toLowerCase();
  return (
    bare === "::" ||
    bare === "::1" ||
    bare === "0:0:0:0:0:0:0:1" ||
    bare === "0:0:0:0:0:0:0:0" ||
    bare.startsWith("fc") ||
    bare.startsWith("fd") ||
    bare.startsWith("fe8") ||
    bare.startsWith("fe9") ||
    bare.startsWith("fea") ||
    bare.startsWith("feb") ||
    bare.startsWith("::ffff:")
  );
}

function hasRawCredentials(rawUrl: string): boolean {
  const schemeSep = rawUrl.indexOf("://");
  const afterScheme = schemeSep === -1 ? rawUrl : rawUrl.slice(schemeSep + 3);
  const authorityEnd = afterScheme.search(/[/?#]/);
  const authority =
    authorityEnd === -1 ? afterScheme : afterScheme.slice(0, authorityEnd);
  return authority.includes("@");
}

function validateHostnameSyntax(hostname: string): boolean {
  if (hostname.length === 0 || hostname.length > 253) return false;
  const labels = hostname.split(".");
  if (labels.length < 2) return false;
  for (const label of labels) {
    if (!HOST_LABEL_REGEX.test(label)) return false;
  }
  const tld = labels[labels.length - 1] ?? "";
  return tld.length >= 2 && !NUMERIC_ONLY_REGEX.test(tld);
}

function getDomainCandidates(hostname: string): string[] {
  const clean = hostname.trim().toLowerCase().replace(/\.+$/, "");
  if (!clean) return [];
  const parts = clean.split(".");
  if (parts.length < 2) return [clean];
  const out: string[] = [];
  for (let i = 0; i <= parts.length - 2; i += 1) {
    out.push(parts.slice(i).join("."));
  }
  return out;
}

export function isUnsupportedBrowserUrl(raw: string | null | undefined): boolean {
  if (!raw) return true;
  const lower = raw.trim().toLowerCase();
  if (!lower) return true;
  return UNSUPPORTED_TAB_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

export function validateShortenUrl(
  input: string,
  options?: { apiBaseUrl?: string; ownHosts?: string[] },
): SharedUrlValidationResult {
  if (typeof input !== "string") {
    return {
      ok: false,
      code: "INVALID_URL",
      message: "Enter a valid URL.",
    };
  }

  const trimmed = input.trim();
  if (!trimmed) {
    return {
      ok: false,
      code: "INVALID_URL",
      message: "Destination URL is required.",
    };
  }

  if (trimmed.length > MAX_URL_LENGTH) {
    return {
      ok: false,
      code: "URL_TOO_LONG",
      message: `URL must be at most ${MAX_URL_LENGTH} characters.`,
    };
  }

  if (trimmed.startsWith("//")) {
    return {
      ok: false,
      code: "UNSUPPORTED_SCHEME",
      message: "Only http and https URLs are supported.",
    };
  }

  let candidate = trimmed;
  const schemeMatch = EXPLICIT_SCHEME_REGEX.exec(trimmed);
  if (schemeMatch) {
    const scheme = schemeMatch[1]!.toLowerCase();
    if (scheme !== "http" && scheme !== "https") {
      return {
        ok: false,
        code: "UNSUPPORTED_SCHEME",
        message: "Only http and https URLs can be shortened.",
      };
    }
    if (!trimmed.slice(scheme.length).startsWith("://")) {
      return {
        ok: false,
        code: "INVALID_URL",
        message: "Invalid URL format.",
      };
    }
  } else {
    candidate = `https://${trimmed}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return {
      ok: false,
      code: "INVALID_URL",
      message: "Invalid destination URL.",
    };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return {
      ok: false,
      code: "UNSUPPORTED_SCHEME",
      message: "Only http and https URLs can be shortened.",
    };
  }

  if (parsed.username !== "" || parsed.password !== "" || hasRawCredentials(trimmed)) {
    return {
      ok: false,
      code: "CREDENTIALS_NOT_ALLOWED",
      message: "URLs must not contain embedded credentials.",
    };
  }

  const normalized = parsed.toString();
  if (normalized.length > MAX_URL_LENGTH) {
    return {
      ok: false,
      code: "URL_TOO_LONG",
      message: `URL must be at most ${MAX_URL_LENGTH} characters.`,
    };
  }

  const hostname = parsed.hostname.toLowerCase();

  if (hostname.startsWith("[") || hostname.includes(":")) {
    if (isPrivateOrReservedIpv6(hostname)) {
      return {
        ok: false,
        code: "PRIVATE_HOST_NOT_ALLOWED",
        message: "Private and loopback IP addresses cannot be shortened.",
      };
    }
    return {
      ok: false,
      code: "IP_ADDRESS_NOT_ALLOWED",
      message: "IP address destinations cannot be shortened.",
    };
  }

  const ipv4Match = IPV4_REGEX.exec(hostname);
  if (ipv4Match) {
    const octets: [number, number, number, number] = [
      Number(ipv4Match[1]),
      Number(ipv4Match[2]),
      Number(ipv4Match[3]),
      Number(ipv4Match[4]),
    ];
    if (octets.every((n) => n >= 0 && n <= 255)) {
      if (isPrivateOrReservedIpv4(octets)) {
        return {
          ok: false,
          code: "PRIVATE_HOST_NOT_ALLOWED",
          message: "Private and loopback IP addresses cannot be shortened.",
        };
      }
      return {
        ok: false,
        code: "IP_ADDRESS_NOT_ALLOWED",
        message: "IP address destinations cannot be shortened.",
      };
    }
  }

  if (
    LOCAL_EXACT_HOSTS.has(hostname) ||
    LOCAL_SUFFIXES.some((s) => hostname.endsWith(s)) ||
    !hostname.includes(".")
  ) {
    return {
      ok: false,
      code: "PRIVATE_HOST_NOT_ALLOWED",
      message: "Local and internal hosts cannot be shortened.",
    };
  }

  if (!validateHostnameSyntax(hostname)) {
    return {
      ok: false,
      code: "INVALID_HOST",
      message: "URL has an invalid hostname.",
    };
  }

  const blocked = new Set<string>(KNOWN_SHORTENER_HOSTS);
  if (options?.apiBaseUrl) {
    try {
      const apiHost = new URL(options.apiBaseUrl).hostname.toLowerCase();
      if (apiHost && apiHost !== "localhost" && apiHost !== "127.0.0.1") {
        blocked.add(apiHost);
      }
    } catch {
      // ignore invalid apiBaseUrl
    }
  }
  for (const h of options?.ownHosts ?? []) {
    const clean = h.trim().toLowerCase();
    if (clean) blocked.add(clean);
  }

  const candidates = getDomainCandidates(hostname);
  if (blocked.has(hostname) || candidates.some((c) => blocked.has(c))) {
    return {
      ok: false,
      code: "BLOCKED_HOST",
      message: "Shortening links to this host is not allowed.",
    };
  }

  return { ok: true, url: normalized, hostname };
}

/**
 * Extracts a shortenable URL from selected page text (e.g. context menu
 * "Shorten selected text as URL"). Handles bare domains like `example.com/docs`
 * or full `https://...` URLs trimmed of surrounding punctuation.
 */
export function extractUrlFromSelection(
  rawSelection: string | null | undefined,
  options?: { apiBaseUrl?: string; ownHosts?: string[] },
): SharedUrlValidationResult {
  if (!rawSelection) {
    return {
      ok: false,
      code: "INVALID_URL",
      message: "Selected text is empty.",
    };
  }

  const trimmed = rawSelection
    .trim()
    .replace(/^[<("'`[\s]+/, "")
    .replace(/[>)"'`\].,;:!?\s]+$/, "");

  if (!trimmed || /\s/.test(trimmed)) {
    // Try extracting the first http(s) URL inside a multi-word selection
    const match = rawSelection.match(/https?:\/\/[^\s<>"')]+/i);
    if (!match) {
      return {
        ok: false,
        code: "INVALID_URL",
        message: "Selected text does not look like a valid URL.",
      };
    }
    return validateShortenUrl(match[0].replace(/[.,;:!?]+$/, ""), options);
  }

  return validateShortenUrl(trimmed, options);
}

