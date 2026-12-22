import {
  extractUrlFromSelection,
  parseExtensionAuthCallbackUrl,
  validateExtensionRedirectUri,
  validateShortenUrl,
  type Link,
} from "@sjr-short/shared";
import { ExtensionApiClient, ExtensionApiError } from "./api";
import { getApiBaseUrl } from "./config";
import { t } from "./i18n";
import type { ExtensionStorage } from "./storage";
import type { BackgroundResponse, WorkspaceConnection } from "./types";

export const CONTEXT_MENU_IDS = {
  shortenLink: "sjr-shorten-link",
  shortenPage: "sjr-shorten-page",
  shortenSelection: "sjr-shorten-selection",
} as const;

export interface BrowserActionEffects {
  copyToClipboard: (text: string) => Promise<boolean>;
  flashBadge: (text: string, color: string, durationMs?: number) => Promise<void>;
  notify: (title: string, message: string) => Promise<void>;
  openConnectFlow?: () => Promise<void>;
}

export interface ContextClickInfo {
  menuItemId: string | number;
  linkUrl?: string;
  pageUrl?: string;
  selectionText?: string;
}

export interface ActiveTabSnapshot {
  url?: string;
  title?: string;
}

export interface QuickShortenResult {
  ok: boolean;
  link?: Link;
  reusedExisting?: boolean;
  copied?: boolean;
  errorCode?: string;
  errorMessage?: string;
}

export function generateCryptoStateNonce(): string {
  const bytes = new Uint8Array(24);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Pure, testable handler for quick-shortening from context menus or keyboard shortcuts.
 */
export async function handleQuickShortenUrl(params: {
  rawUrl: string;
  title?: string;
  storage: ExtensionStorage;
  effects: BrowserActionEffects;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}): Promise<QuickShortenResult> {
  const baseUrl = params.baseUrl ?? getApiBaseUrl();
  const state = await params.storage.getState();
  const conn = await params.storage.getActiveConnection();

  if (!conn || conn.expired) {
    await params.effects.flashBadge("!", "#F59E0B", 2500);
    await params.effects.notify(
      t("notifTitleError"),
      conn?.expired ? t("reconnectCta") : t("connectCta"),
    );
    return {
      ok: false,
      errorCode: conn?.expired ? "SESSION_EXPIRED" : "NOT_SIGNED_IN",
      errorMessage: conn?.expired ? t("reconnectCta") : t("connectCta"),
    };
  }

  const cachedDomains = state.domainsByWorkspace[conn.workspaceId] ?? [];
  const ownHosts = cachedDomains.map((d) => d.hostname);

  const urlCheck = validateShortenUrl(params.rawUrl, {
    apiBaseUrl: baseUrl,
    ownHosts,
  });
  if (!urlCheck.ok) {
    await params.effects.flashBadge("!", "#EF4444", 2500);
    await params.effects.notify(t("notifTitleError"), urlCheck.message);
    return {
      ok: false,
      errorCode: urlCheck.code,
      errorMessage: urlCheck.message,
    };
  }

  const api = new ExtensionApiClient({
    baseUrl,
    apiKey: conn.apiKey,
    fetchImpl: params.fetchImpl,
    onUnauthorized: async () => {
      await params.storage.markConnectionExpired(conn.workspaceId);
    },
  });

  try {
    // Check for an existing active link first to avoid unnecessary duplicates
    let link = await api.findExistingLinkByDestination(urlCheck.url, ownHosts);
    let reusedExisting = Boolean(link);

    if (!link) {
      const preferredDomain =
        state.settings.defaultDomainByWorkspace[conn.workspaceId] ?? undefined;
      link = await api.createShortLink({
        url: urlCheck.url,
        title: params.title,
        domain: preferredDomain ?? undefined,
        ownHosts,
      });
      reusedExisting = false;
    }

    await params.storage.prependRecentLink(conn.workspaceId, link);

    let copied = false;
    if (state.settings.autoCopy) {
      copied = await params.effects.copyToClipboard(link.short_url);
    }

    // Green checkmark badge for 2 seconds
    await params.effects.flashBadge("✓", "#10B981", 2000);

    if (state.settings.showNotifications) {
      const msg = copied
        ? `${link.short_url} copied to clipboard.`
        : `${link.short_url} created.`;
      await params.effects.notify(t("notifTitleSuccess"), msg);
    }

    return { ok: true, link, reusedExisting, copied };
  } catch (err) {
    const apiErr = err instanceof ExtensionApiError ? err : null;
    await params.effects.flashBadge("!", "#EF4444", 2500);
    await params.effects.notify(
      t("notifTitleError"),
      apiErr?.message ?? "Failed to shorten link.",
    );
    return {
      ok: false,
      errorCode: apiErr?.code ?? "UNKNOWN_ERROR",
      errorMessage: apiErr?.message ?? "Failed to shorten link.",
    };
  }
}

/**
 * Dispatches Chrome/Edge/Firefox context menu clicks cleanly.
 */
export async function handleContextMenuClick(params: {
  info: ContextClickInfo;
  tab?: ActiveTabSnapshot;
  storage: ExtensionStorage;
  effects: BrowserActionEffects;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}): Promise<QuickShortenResult> {
  const { info, tab, storage, effects, baseUrl, fetchImpl } = params;

  if (info.menuItemId === CONTEXT_MENU_IDS.shortenLink) {
    if (!info.linkUrl) {
      return { ok: false, errorCode: "NO_URL", errorMessage: "No link URL found." };
    }
    return handleQuickShortenUrl({
      rawUrl: info.linkUrl,
      storage,
      effects,
      baseUrl,
      fetchImpl,
    });
  }

  if (info.menuItemId === CONTEXT_MENU_IDS.shortenPage) {
    const targetUrl = info.pageUrl || tab?.url || "";
    return handleQuickShortenUrl({
      rawUrl: targetUrl,
      title: tab?.title,
      storage,
      effects,
      baseUrl,
      fetchImpl,
    });
  }

  if (info.menuItemId === CONTEXT_MENU_IDS.shortenSelection) {
    const extracted = extractUrlFromSelection(info.selectionText, {
      apiBaseUrl: baseUrl ?? getApiBaseUrl(),
    });
    if (!extracted.ok) {
      await effects.flashBadge("!", "#EF4444", 2500);
      await effects.notify(t("notifTitleError"), extracted.message);
      return {
        ok: false,
        errorCode: extracted.code,
        errorMessage: extracted.message,
      };
    }
    return handleQuickShortenUrl({
      rawUrl: extracted.url,
      storage,
      effects,
      baseUrl,
      fetchImpl,
    });
  }

  return {
    ok: false,
    errorCode: "UNKNOWN_MENU",
    errorMessage: "Unsupported context menu item.",
  };
}

export interface IdentityFlowAdapter {
  getRedirectURL: (path?: string) => string;
  launchWebAuthFlow: (details: {
    url: string;
    interactive: boolean;
  }) => Promise<string | undefined>;
}

/**
 * Runs the `identity.launchWebAuthFlow` sign-in handoff, strictly validating
 * the redirect URL, `state` nonce, and `#fragment` token payload before saving
 * the scoped API key into `storage.local`.
 */
export async function runExtensionAuthHandoff(params: {
  identity: IdentityFlowAdapter;
  storage: ExtensionStorage;
  workspaceSlug?: string;
  baseUrl?: string;
  extraAllowedRedirectOrigins?: readonly string[];
}): Promise<BackgroundResponse> {
  const baseUrl = (params.baseUrl ?? getApiBaseUrl()).replace(/\/+$/, "");
  const redirectUri = params.identity.getRedirectURL("callback");
  // Derive this running extension's own browser-assigned identity host so
  // `validateExtensionRedirectUri` enforces strict protocol/format rules client-side;
  // the SJr Short server independently enforces the official EXTENSION_OFFICIAL_IDS allowlist.
  let selfChromiumId: string | undefined;
  let selfFirefoxId: string | undefined;
  try {
    const parsedHost = new URL(redirectUri).hostname.toLowerCase();
    const chromiumMatch = /^([a-p]{32})\.chromiumapp\.org$/.exec(parsedHost);
    const firefoxMatch = /^([a-f0-9]{20,64})\.extensions\.allizom\.org$/.exec(
      parsedHost,
    );
    selfChromiumId = chromiumMatch?.[1];
    selfFirefoxId = firefoxMatch?.[1];
  } catch {
    // Handled cleanly by validateExtensionRedirectUri below
  }

  const redirectCheck = validateExtensionRedirectUri(redirectUri, {
    officialChromiumIds: selfChromiumId ? [selfChromiumId] : undefined,
    officialFirefoxIds: selfFirefoxId ? [selfFirefoxId] : undefined,
    extraAllowedOrigins: params.extraAllowedRedirectOrigins,
    allowNonProdExtraOrigins: Boolean(params.extraAllowedRedirectOrigins?.length),
  });
  if (!redirectCheck.ok) {
    return {
      ok: false,
      code: redirectCheck.code,
      message: redirectCheck.message,
    };
  }

  const state = generateCryptoStateNonce();
  const authUrl = new URL(`${baseUrl}/extension/auth`);
  authUrl.searchParams.set("redirect_uri", redirectCheck.redirectUri);
  authUrl.searchParams.set("state", state);
  if (params.workspaceSlug) {
    authUrl.searchParams.set("workspace", params.workspaceSlug);
  }

  let callbackUrl: string | undefined;
  try {
    callbackUrl = await params.identity.launchWebAuthFlow({
      url: authUrl.toString(),
      interactive: true,
    });
  } catch (err) {
    return {
      ok: false,
      code: "AUTH_CANCELLED",
      message:
        err instanceof Error
          ? err.message
          : "Sign-in window was closed before completing authorization.",
    };
  }

  if (!callbackUrl) {
    return {
      ok: false,
      code: "AUTH_CANCELLED",
      message: "Authorization was cancelled.",
    };
  }

  const parsed = parseExtensionAuthCallbackUrl(callbackUrl, state);
  if (!parsed.ok) {
    return {
      ok: false,
      code: parsed.code,
      message: parsed.message,
    };
  }

  const connection: WorkspaceConnection = {
    apiKey: parsed.payload.token,
    keyId: parsed.payload.keyId,
    keyPrefix: parsed.payload.keyPrefix,
    workspaceId: parsed.payload.workspaceId,
    workspaceSlug: parsed.payload.workspaceSlug,
    workspaceName: parsed.payload.workspaceName,
    userEmail: parsed.payload.userEmail,
    defaultDomainId: parsed.payload.defaultDomainId,
    connectedAt: new Date().toISOString(),
    expired: false,
  };

  await params.storage.saveConnection(connection);
  return { ok: true, connection };
}

