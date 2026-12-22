/**
 * Shared validation for the Browser Extension OAuth-like sign-in handoff
 * (`chrome.identity.launchWebAuthFlow` / `browser.identity.launchWebAuthFlow`).
 *
 * Security invariants:
 * - Only accepts official browser extension IDs explicitly listed in the server's
 *   allowlist (`officialChromiumIds`, `officialFirefoxIds`, or combined `officialIds`
 *   in `chromium:<id>` / `firefox:<id>` form):
 *   - Chromium (Chrome / Edge): `https://<official-32-char-a-p-id>.chromiumapp.org/*`
 *   - Firefox: `https://<official-hex-id>.extensions.allizom.org/*`
 * - `extraAllowedOrigins` (`EXTENSION_ALLOWED_REDIRECT_ORIGINS`) is ONLY honored
 *   when `allowNonProdExtraOrigins: true` (non-production environments).
 * - Never accepts arbitrary `https://`, `http://`, `javascript:`, or wildcard origins.
 * - Requires a high-entropy `state` nonce (16-128 URL-safe chars).
 * - Delivers the scoped API key strictly in the URL **fragment** (`#...`), never in query params.
 */

const CHROMIUM_REDIRECT_HOST_RE = /^([a-p]{32})\.chromiumapp\.org$/;
const FIREFOX_REDIRECT_HOST_RE =
  /^([a-f0-9]{20,64})\.extensions\.allizom\.org$/;
const FIREFOX_HEX_ID_RE = /^[a-f0-9]{20,64}$/;
const FIREFOX_GECKO_EMAIL_ID_RE =
  /^[a-z0-9._-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
const FIREFOX_GECKO_GUID_RE =
  /^\{[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\}$/i;
const STATE_NONCE_RE = /^[A-Za-z0-9_-]{16,128}$/;

/**
 * Pure-JS RFC 3174 SHA-1 hex digest (zero Node-only imports so this module stays
 * browser-, Edge-, and Node-safe). Used to derive Firefox's `extensions.allizom.org`
 * redirect subdomain from a Gecko add-on ID like `extension@sjrshort.com`.
 */
export function sha1Hex(input: string): string {
  const utf8 = new TextEncoder().encode(input);
  const bitLen = utf8.length * 8;
  const totalLen = Math.ceil((utf8.length + 9) / 64) * 64;
  const buf = new Uint8Array(totalLen);
  buf.set(utf8);
  buf[utf8.length] = 0x80;

  const view = new DataView(buf.buffer);
  view.setUint32(totalLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(totalLen - 4, bitLen >>> 0, false);

  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;
  const w = new Uint32Array(80);

  for (let offset = 0; offset < totalLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 80; i += 1) {
      const n = w[i - 3]! ^ w[i - 8]! ^ w[i - 14]! ^ w[i - 16]!;
      w[i] = ((n << 1) | (n >>> 31)) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;

    for (let i = 0; i < 80; i += 1) {
      let f = 0;
      let k = 0;
      if (i < 20) {
        f = (b & c) | (~b & d);
        k = 0x5a827999;
      } else if (i < 40) {
        f = b ^ c ^ d;
        k = 0x6ed9eba1;
      } else if (i < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8f1bbcdc;
      } else {
        f = b ^ c ^ d;
        k = 0xca62c1d6;
      }
      const temp = ((((a << 5) | (a >>> 27)) >>> 0) + f + e + k + w[i]!) >>> 0;
      e = d;
      d = c;
      c = ((b << 30) | (b >>> 2)) >>> 0;
      b = a;
      a = temp;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
  }

  return [h0, h1, h2, h3, h4]
    .map((n) => n.toString(16).padStart(8, "0"))
    .join("");
}

/**
 * Normalizes a Firefox extension allowlist entry into the lowercase hex subdomain
 * used by `browser.identity.getRedirectURL()` (`https://<sha1>.extensions.allizom.org/`).
 * Accepts either a pre-computed 20-64 char hex hash OR a Gecko add-on ID
 * (e.g. `extension@sjrshort.com` or `{uuid}`).
 */
export function deriveFirefoxRedirectId(rawId: string): string | null {
  const trimmed = rawId.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (FIREFOX_HEX_ID_RE.test(lower)) {
    return lower;
  }
  if (FIREFOX_GECKO_EMAIL_ID_RE.test(trimmed) || FIREFOX_GECKO_GUID_RE.test(trimmed)) {
    return sha1Hex(trimmed);
  }
  return null;
}

export interface OfficialExtensionAllowlist {
  chromium: string[];
  firefox: string[];
}

/**
 * Parses separate Chromium/Firefox ID lists plus optional combined `EXTENSION_OFFICIAL_IDS`
 * entries (`chromium:<id>`, `firefox:<id>`, bare 32-char `[a-p]` Chromium IDs, hex Firefox
 * redirect hashes, or Firefox Gecko add-on IDs such as `extension@sjrshort.com`).
 */
export function parseOfficialExtensionAllowlist(input?: {
  chromiumIds?: readonly string[];
  firefoxIds?: readonly string[];
  combinedIds?: readonly string[];
}): OfficialExtensionAllowlist {
  const chromium = new Set<string>();
  const firefox = new Set<string>();

  for (const id of input?.chromiumIds ?? []) {
    const clean = id.trim().toLowerCase();
    if (/^[a-p]{32}$/.test(clean)) chromium.add(clean);
  }
  for (const id of input?.firefoxIds ?? []) {
    const derived = deriveFirefoxRedirectId(id);
    if (derived) firefox.add(derived);
  }
  for (const entry of input?.combinedIds ?? []) {
    const trimmed = entry.trim();
    const clean = trimmed.toLowerCase();
    if (clean.startsWith("chromium:")) {
      const id = clean.slice("chromium:".length).trim();
      if (/^[a-p]{32}$/.test(id)) chromium.add(id);
    } else if (clean.startsWith("chrome:") || clean.startsWith("edge:")) {
      const id = clean.slice(clean.indexOf(":") + 1).trim();
      if (/^[a-p]{32}$/.test(id)) chromium.add(id);
    } else if (clean.startsWith("firefox:")) {
      const rawId = trimmed.slice("firefox:".length).trim();
      const derived = deriveFirefoxRedirectId(rawId);
      if (derived) firefox.add(derived);
    } else if (/^[a-p]{32}$/.test(clean)) {
      chromium.add(clean);
    } else {
      const derived = deriveFirefoxRedirectId(trimmed);
      if (derived) firefox.add(derived);
    }
  }

  return {
    chromium: [...chromium],
    firefox: [...firefox],
  };
}

export interface ValidateRedirectOptions {
  /** Official Chromium/Edge extension IDs allowed to request keys. */
  officialChromiumIds?: readonly string[];
  /** Official Firefox extension redirect IDs allowed to request keys. */
  officialFirefoxIds?: readonly string[];
  /** Optional combined list (`chromium:<id>,firefox:<id>`). */
  officialIds?: readonly string[];
  /** Optional explicit extra allowed origins (ONLY honored when `allowNonProdExtraOrigins: true`). */
  extraAllowedOrigins?: readonly string[];
  /** Must be false in production so `extraAllowedOrigins` cannot bypass the official ID allowlist. */
  allowNonProdExtraOrigins?: boolean;
}

export type RedirectValidationResult =
  | {
      ok: true;
      redirectUri: string;
      origin: string;
      browser: "chromium" | "firefox" | "custom";
      extensionId: string;
    }
  | {
      ok: false;
      code: "INVALID_REDIRECT_URI" | "UNAUTHORIZED_EXTENSION_ID";
      message: string;
    };

export function validateExtensionStateNonce(
  rawState: string | null | undefined,
):
  | { ok: true; state: string }
  | { ok: false; code: "INVALID_STATE"; message: string } {
  if (!rawState || typeof rawState !== "string") {
    return {
      ok: false,
      code: "INVALID_STATE",
      message: "Missing security state nonce.",
    };
  }
  const trimmed = rawState.trim();
  if (!STATE_NONCE_RE.test(trimmed)) {
    return {
      ok: false,
      code: "INVALID_STATE",
      message:
        "Invalid security state nonce (must be 16-128 URL-safe characters).",
    };
  }
  return { ok: true, state: trimmed };
}

export function validateExtensionRedirectUri(
  rawRedirectUri: string | null | undefined,
  options?: ValidateRedirectOptions,
): RedirectValidationResult {
  if (!rawRedirectUri || typeof rawRedirectUri !== "string") {
    return {
      ok: false,
      code: "INVALID_REDIRECT_URI",
      message: "Missing extension redirect_uri.",
    };
  }

  const trimmed = rawRedirectUri.trim();
  if (!trimmed || trimmed.length > 512) {
    return {
      ok: false,
      code: "INVALID_REDIRECT_URI",
      message: "Invalid extension redirect_uri length.",
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      code: "INVALID_REDIRECT_URI",
      message: "Malformed extension redirect_uri.",
    };
  }

  if (parsed.username || parsed.password) {
    return {
      ok: false,
      code: "INVALID_REDIRECT_URI",
      message: "redirect_uri must not contain credentials.",
    };
  }

  if (parsed.hash) {
    return {
      ok: false,
      code: "INVALID_REDIRECT_URI",
      message: "redirect_uri must not contain a URL fragment.",
    };
  }

  const allowlist = parseOfficialExtensionAllowlist({
    chromiumIds: options?.officialChromiumIds,
    firefoxIds: options?.officialFirefoxIds,
    combinedIds: options?.officialIds,
  });
  const chromiumSet = new Set(allowlist.chromium);
  const firefoxSet = new Set(allowlist.firefox);

  const host = parsed.hostname.toLowerCase();
  const origin = parsed.origin.toLowerCase();

  // Official Chromium / Edge identity redirect host (strictly pinned to official ID allowlist)
  const chromiumMatch =
    parsed.protocol === "https:" && !parsed.port
      ? CHROMIUM_REDIRECT_HOST_RE.exec(host)
      : null;
  if (chromiumMatch?.[1]) {
    const extId = chromiumMatch[1];
    if (!chromiumSet.has(extId)) {
      return {
        ok: false,
        code: "UNAUTHORIZED_EXTENSION_ID",
        message:
          "This Chromium/Edge extension ID is not an official authorized SJr Short extension.",
      };
    }
    return {
      ok: true,
      redirectUri: parsed.toString(),
      origin,
      browser: "chromium",
      extensionId: extId,
    };
  }

  // Official Firefox identity redirect host (strictly pinned to official ID allowlist)
  const firefoxMatch =
    parsed.protocol === "https:" && !parsed.port
      ? FIREFOX_REDIRECT_HOST_RE.exec(host)
      : null;
  if (firefoxMatch?.[1]) {
    const extId = firefoxMatch[1];
    if (!firefoxSet.has(extId)) {
      return {
        ok: false,
        code: "UNAUTHORIZED_EXTENSION_ID",
        message:
          "This Firefox extension ID is not an official authorized SJr Short extension.",
      };
    }
    return {
      ok: true,
      redirectUri: parsed.toString(),
      origin,
      browser: "firefox",
      extensionId: extId,
    };
  }

  // Non-production explicit allowlist for self-hosted / local test harnesses
  if (options?.allowNonProdExtraOrigins) {
    const extraSet = new Set(
      (options.extraAllowedOrigins ?? [])
        .map((o) => o.trim().toLowerCase().replace(/\/+$/, ""))
        .filter(Boolean),
    );
    if (extraSet.size > 0 && extraSet.has(origin)) {
      return {
        ok: true,
        redirectUri: parsed.toString(),
        origin,
        browser: "custom",
        extensionId: host,
      };
    }
  }

  return {
    ok: false,
    code: "INVALID_REDIRECT_URI",
    message:
      "redirect_uri is not an authorized Chrome, Edge, or Firefox extension redirect origin.",
  };
}

export interface ExtensionAuthFragmentPayload {
  token: string;
  keyId: number;
  keyPrefix: string;
  workspaceId: string;
  workspaceSlug: string;
  workspaceName: string;
  userEmail: string;
  defaultDomainId: number | null;
  state: string;
}

/**
 * Builds the final redirect URL delivering the scoped API key strictly in the
 * URL fragment (`#...`) so it is never logged in server access logs or sent in Referer.
 */
export function buildExtensionAuthRedirectUrl(
  validatedRedirectUri: string,
  payload: ExtensionAuthFragmentPayload,
): string {
  const fragment = new URLSearchParams({
    token: payload.token,
    key_id: String(payload.keyId),
    key_prefix: payload.keyPrefix,
    workspace_id: payload.workspaceId,
    workspace_slug: payload.workspaceSlug,
    workspace_name: payload.workspaceName,
    user_email: payload.userEmail,
    state: payload.state,
  });
  if (payload.defaultDomainId !== null) {
    fragment.set("default_domain_id", String(payload.defaultDomainId));
  }
  return `${validatedRedirectUri}#${fragment.toString()}`;
}

/**
 * Parses and verifies the callback URL returned by `identity.launchWebAuthFlow`.
 */
export function parseExtensionAuthCallbackUrl(
  callbackUrl: string,
  expectedState: string,
):
  | { ok: true; payload: ExtensionAuthFragmentPayload }
  | { ok: false; code: string; message: string } {
  let parsed: URL;
  try {
    parsed = new URL(callbackUrl);
  } catch {
    return {
      ok: false,
      code: "INVALID_CALLBACK",
      message: "Malformed authorization callback URL.",
    };
  }

  const rawHash = parsed.hash.startsWith("#") ? parsed.hash.slice(1) : parsed.hash;
  if (!rawHash) {
    return {
      ok: false,
      code: "MISSING_FRAGMENT",
      message: "Authorization response did not include credentials.",
    };
  }

  const params = new URLSearchParams(rawHash);
  const error = params.get("error");
  if (error) {
    return {
      ok: false,
      code: error,
      message: params.get("error_description") ?? "Authorization was cancelled.",
    };
  }

  const state = params.get("state") ?? "";
  if (!state || state !== expectedState) {
    return {
      ok: false,
      code: "STATE_MISMATCH",
      message: "Security state mismatch. Please try connecting again.",
    };
  }

  const token = params.get("token") ?? "";
  const keyId = Number(params.get("key_id") ?? "0");
  const keyPrefix = params.get("key_prefix") ?? "";
  const workspaceId = params.get("workspace_id") ?? "";
  const workspaceSlug = params.get("workspace_slug") ?? "";
  const workspaceName = params.get("workspace_name") ?? "";
  const userEmail = params.get("user_email") ?? "";
  const rawDefaultDomainId = params.get("default_domain_id");
  const defaultDomainId =
    rawDefaultDomainId && /^\d+$/.test(rawDefaultDomainId)
      ? Number(rawDefaultDomainId)
      : null;

  if (
    !token ||
    !Number.isInteger(keyId) ||
    keyId <= 0 ||
    !workspaceId ||
    !workspaceSlug
  ) {
    return {
      ok: false,
      code: "INCOMPLETE_PAYLOAD",
      message: "Authorization response was incomplete.",
    };
  }

  return {
    ok: true,
    payload: {
      token,
      keyId,
      keyPrefix,
      workspaceId,
      workspaceSlug,
      workspaceName: workspaceName || workspaceSlug,
      userEmail,
      defaultDomainId,
      state,
    },
  };
}
