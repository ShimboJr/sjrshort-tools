import {
  isUnsupportedBrowserUrl,
  validateShortenUrl,
  type ExtensionDomainDto,
  type ExtensionTagDto,
  type ExtensionWorkspaceSummaryDto,
  type Link,
} from "@sjr-short/shared";
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  QrCode,
  RefreshCw,
  Settings,
  Sparkles,
  WifiOff,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { browser } from "wxt/browser";
import { ExtensionApiClient, ExtensionApiError } from "../../lib/api";
import {
  getApiBaseUrl,
  getBillingUrl,
  getDashboardUrl,
} from "../../lib/config";
import { t } from "../../lib/i18n";
import { ExtensionStorage } from "../../lib/storage";
import { applyExtensionTheme } from "../../lib/theme";
import type {
  BackgroundResponse,
  ExtensionStorageState,
  WorkspaceConnection,
} from "../../lib/types";

const storage = new ExtensionStorage();

function BrandIcon() {
  return (
    <svg
      width={28}
      height={28}
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <defs>
        <linearGradient
          id="ext-pop-bg"
          x1="4"
          y1="2"
          x2="44"
          y2="46"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#6366F1" />
          <stop offset="50%" stopColor="#4F46E5" />
          <stop offset="100%" stopColor="#312E81" />
        </linearGradient>
        <radialGradient
          id="ext-pop-glow"
          cx="0"
          cy="0"
          r="1"
          gradientUnits="userSpaceOnUse"
          gradientTransform="translate(39 9) rotate(135) scale(32)"
        >
          <stop offset="0%" stopColor="#06B6D4" stopOpacity="0.38" />
          <stop offset="100%" stopColor="#06B6D4" stopOpacity="0" />
        </radialGradient>
        <linearGradient
          id="ext-pop-link"
          x1="14"
          y1="35.75"
          x2="34"
          y2="27.25"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#22D3EE" />
          <stop offset="55%" stopColor="#A5F3FC" />
          <stop offset="100%" stopColor="#FFFFFF" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="44" height="44" rx="12" fill="url(#ext-pop-bg)" />
      <rect
        x="2"
        y="2"
        width="44"
        height="44"
        rx="12"
        fill="url(#ext-pop-glow)"
      />
      <rect
        x="2.6"
        y="2.6"
        width="42.8"
        height="42.8"
        rx="11.4"
        stroke="#FFFFFF"
        strokeOpacity="0.16"
        strokeWidth="1.2"
      />
      <path
        d="M33.25 12.25H18.75A4.25 4.25 0 0 0 18.75 20.75H28.25"
        stroke="#FFFFFF"
        strokeWidth="4.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M14.75 35.75H29.25A4.25 4.25 0 0 0 29.25 27.25H19.75"
        stroke="url(#ext-pop-link)"
        strokeWidth="4.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function PopupApp() {
  const [storeState, setStoreState] = useState<ExtensionStorageState | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);

  // Active tab state
  const [urlInput, setUrlInput] = useState("");
  const [pageTitle, setPageTitle] = useState("");
  const [unsupportedTabUrl, setUnsupportedTabUrl] = useState<string | null>(
    null,
  );

  // Optional controls
  const [showOptions, setShowOptions] = useState(false);
  const [aliasInput, setAliasInput] = useState("");
  const [selectedTag, setSelectedTag] = useState("");
  const [selectedDomain, setSelectedDomain] = useState<string>("");

  // Live API states
  const [existingMatch, setExistingMatch] = useState<Link | null>(null);
  const [shortening, setShortening] = useState(false);
  const [resultLink, setResultLink] = useState<Link | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showQr, setShowQr] = useState(false);
  const [errorBanner, setErrorBanner] = useState<{
    kind: string;
    message: string;
    retryAfterSeconds?: number;
    requiredPlan?: string;
  } | null>(null);
  const [announcement, setAnnouncement] = useState("");

  const qrContainerRef = useRef<HTMLDivElement | null>(null);

  const activeConnection: WorkspaceConnection | null = useMemo(() => {
    if (!storeState) return null;
    if (
      storeState.activeWorkspaceId &&
      storeState.connections[storeState.activeWorkspaceId]
    ) {
      return storeState.connections[storeState.activeWorkspaceId]!;
    }
    return Object.values(storeState.connections)[0] ?? null;
  }, [storeState]);

  const domains: ExtensionDomainDto[] = useMemo(() => {
    if (!storeState || !activeConnection) return [];
    return storeState.domainsByWorkspace[activeConnection.workspaceId] ?? [];
  }, [storeState, activeConnection]);

  const tags: ExtensionTagDto[] = useMemo(() => {
    if (!storeState || !activeConnection) return [];
    return storeState.tagsByWorkspace[activeConnection.workspaceId] ?? [];
  }, [storeState, activeConnection]);

  const recentLinks: Link[] = useMemo(() => {
    if (!storeState || !activeConnection) return [];
    return (
      storeState.recentLinksByWorkspace[activeConnection.workspaceId] ?? []
    );
  }, [storeState, activeConnection]);

  const workspaces: ExtensionWorkspaceSummaryDto[] = useMemo(() => {
    if (!storeState) return [];
    if (storeState.knownWorkspaces.length > 0) {
      return storeState.knownWorkspaces;
    }
    return Object.values(storeState.connections).map((c) => ({
      id: c.workspaceId,
      slug: c.workspaceSlug,
      name: c.workspaceName,
      type: "personal",
      role: "owner",
      plan: "free",
      defaultDomainId: c.defaultDomainId,
    }));
  }, [storeState]);

  const announce = useCallback((msg: string) => {
    setAnnouncement("");
    requestAnimationFrame(() => setAnnouncement(msg));
  }, []);

  const copyText = useCallback(
    async (text: string, key: string) => {
      try {
        await navigator.clipboard.writeText(text);
        setCopiedId(key);
        announce(`Copied ${text} to clipboard.`);
        setTimeout(() => {
          setCopiedId((prev) => (prev === key ? null : prev));
        }, 1800);
        return true;
      } catch {
        announce("Could not copy to clipboard.");
        return false;
      }
    },
    [announce],
  );

  const syncWorkspaceData = useCallback(
    async (conn: WorkspaceConnection, currentTabUrl: string) => {
      if (conn.expired) return;
      const api = new ExtensionApiClient({
        apiKey: conn.apiKey,
        onUnauthorized: async () => {
          const next = await storage.markConnectionExpired(conn.workspaceId);
          setStoreState(next);
        },
      });

      try {
        const [me, recent, tagList] = await Promise.all([
          api.getSessionMe(),
          api.getRecentLinks(10),
          api.getTags().catch(() => [] as ExtensionTagDto[]),
        ]);

        let nextState = await storage.cacheWorkspaceMetadata({
          workspaceId: conn.workspaceId,
          workspaces: me.workspaces,
          domains: me.domains,
          tags: tagList,
        });
        nextState = await storage.cacheRecentLinks(conn.workspaceId, recent);
        setStoreState(nextState);

        // Apply saved default domain (extension setting overrides workspace default)
        const savedDomain =
          nextState.settings.defaultDomainByWorkspace[conn.workspaceId];
        if (savedDomain !== undefined) {
          setSelectedDomain(savedDomain ?? "");
        } else if (me.workspace.defaultDomainId) {
          const found = me.domains.find(
            (d) => d.id === me.workspace.defaultDomainId,
          );
          setSelectedDomain(found?.hostname ?? "");
        }

        // Duplicate destination check
        if (currentTabUrl && !isUnsupportedBrowserUrl(currentTabUrl)) {
          const dup = await api
            .findExistingLinkByDestination(
              currentTabUrl,
              me.domains.map((d) => d.hostname),
            )
            .catch(() => null);
          setExistingMatch(dup);
        }
      } catch (err) {
        if (err instanceof ExtensionApiError) {
          if (err.kind === "offline") {
            setErrorBanner({ kind: "offline", message: err.message });
          } else if (err.kind === "rate_limited") {
            setErrorBanner({
              kind: "rate_limited",
              message: err.message,
              retryAfterSeconds: err.retryAfterSeconds,
            });
          }
        }
      }
    },
    [],
  );

  // Initial load: storage + active tab
  useEffect(() => {
    let active = true;
    void (async () => {
      const state = await storage.getState();
      if (!active) return;
      setStoreState(state);
      applyExtensionTheme(state.settings.theme);

      let tabUrl = "";
      let tabTitle = "";
      try {
        const tabs = await browser.tabs.query({
          active: true,
          currentWindow: true,
        });
        const first = tabs[0];
        tabUrl = first?.url ?? "";
        tabTitle = first?.title ?? "";
      } catch {
        // Fallback if tabs API unavailable in test harness
      }

      if (!active) return;
      setPageTitle(tabTitle);
      if (tabUrl && isUnsupportedBrowserUrl(tabUrl)) {
        setUnsupportedTabUrl(tabUrl);
        setUrlInput("");
      } else {
        setUnsupportedTabUrl(null);
        setUrlInput(tabUrl);
      }

      const conn =
        (state.activeWorkspaceId &&
          state.connections[state.activeWorkspaceId]) ||
        Object.values(state.connections)[0] ||
        null;

      setLoading(false);
      if (conn && !conn.expired) {
        void syncWorkspaceData(conn, tabUrl);
      }
    })();

    return () => {
      active = false;
    };
  }, [syncWorkspaceData]);

  // Render inline QR when toggled open
  useEffect(() => {
    if (!showQr || !resultLink?.short_url || !qrContainerRef.current) return;
    let cancelled = false;
    void (async () => {
      const QRCodeStyling = (await import("qr-code-styling")).default;
      if (cancelled || !qrContainerRef.current) return;
      const qr = new QRCodeStyling({
        width: 152,
        height: 152,
        type: "svg",
        data: resultLink.short_url,
        margin: 6,
        dotsOptions: { color: "#0F172A", type: "rounded" },
        backgroundOptions: { color: "#FFFFFF" },
      });
      qrContainerRef.current.innerHTML = "";
      qr.append(qrContainerRef.current);
    })();
    return () => {
      cancelled = true;
    };
  }, [showQr, resultLink?.short_url]);

  async function handleConnect(workspaceSlug?: string) {
    setConnecting(true);
    setErrorBanner(null);
    try {
      const res = (await browser.runtime.sendMessage({
        type: "START_AUTH_HANDOFF",
        workspaceSlug,
      })) as BackgroundResponse;
      if (!res?.ok || !res.connection) {
        setErrorBanner({
          kind: "auth",
          message: res?.ok === false ? res.message : "Could not connect.",
        });
        return;
      }
      const fresh = await storage.getState();
      setStoreState(fresh);
      announce(`Connected to ${res.connection.workspaceName}.`);
      void syncWorkspaceData(res.connection, urlInput);
    } catch {
      setErrorBanner({
        kind: "auth",
        message: "Authorization window could not be opened.",
      });
    } finally {
      setConnecting(false);
    }
  }

  async function handleWorkspaceChange(nextWorkspaceId: string) {
    if (!storeState) return;
    const existingConn = storeState.connections[nextWorkspaceId];
    if (existingConn && !existingConn.expired) {
      const next = await storage.setActiveWorkspace(nextWorkspaceId);
      setStoreState(next);
      setResultLink(null);
      setExistingMatch(null);
      setErrorBanner(null);
      void syncWorkspaceData(existingConn, urlInput);
      return;
    }
    const targetWs = workspaces.find((w) => w.id === nextWorkspaceId);
    await handleConnect(targetWs?.slug);
  }

  async function handleShortenSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!activeConnection || activeConnection.expired) return;

    setErrorBanner(null);
    const ownHosts = domains.map((d) => d.hostname);
    const check = validateShortenUrl(urlInput, {
      apiBaseUrl: getApiBaseUrl(),
      ownHosts,
    });
    if (!check.ok) {
      setErrorBanner({ kind: "validation", message: check.message });
      announce(check.message);
      return;
    }

    setShortening(true);
    try {
      const api = new ExtensionApiClient({
        apiKey: activeConnection.apiKey,
        onUnauthorized: async () => {
          const next = await storage.markConnectionExpired(
            activeConnection.workspaceId,
          );
          setStoreState(next);
        },
      });

      const created = await api.createShortLink({
        url: check.url,
        title: pageTitle || undefined,
        alias: aliasInput.trim() || undefined,
        domain: selectedDomain || undefined,
        tags: selectedTag ? [selectedTag] : undefined,
        ownHosts,
      });

      const nextState = await storage.prependRecentLink(
        activeConnection.workspaceId,
        created,
      );
      setStoreState(nextState);
      setResultLink(created);
      setExistingMatch(null);
      setAliasInput("");
      setShowQr(false);

      if (nextState.settings.autoCopy) {
        await copyText(created.short_url, "result");
      } else {
        announce(`Short link created: ${created.short_url}`);
      }

      void browser.runtime
        .sendMessage({ type: "FLASH_SUCCESS_BADGE" })
        .catch(() => {});
    } catch (err) {
      if (err instanceof ExtensionApiError) {
        setErrorBanner({
          kind: err.kind,
          message: err.message,
          retryAfterSeconds: err.retryAfterSeconds,
          requiredPlan: err.requiredPlan,
        });
        announce(err.message);
      } else {
        setErrorBanner({
          kind: "server",
          message: "Failed to create short link.",
        });
      }
    } finally {
      setShortening(false);
    }
  }

  async function handleUseExisting() {
    if (!existingMatch) return;
    setResultLink(existingMatch);
    setExistingMatch(null);
    setShowQr(false);
    if (storeState?.settings.autoCopy !== false) {
      await copyText(existingMatch.short_url, "result");
    } else {
      announce(`Selected existing short link ${existingMatch.short_url}`);
    }
  }

  async function handleDownloadQrPng() {
    if (!resultLink?.short_url) return;
    const QRCodeStyling = (await import("qr-code-styling")).default;
    const qr = new QRCodeStyling({
      width: 512,
      height: 512,
      type: "canvas",
      data: resultLink.short_url,
      margin: 12,
      dotsOptions: { color: "#0F172A", type: "rounded" },
      backgroundOptions: { color: "#FFFFFF" },
    });
    await qr.download({
      name: `sjrshort-${resultLink.code}-qr`,
      extension: "png",
    });
  }

  function openExternal(url: string) {
    void browser.tabs.create({ url });
  }

  function openOptionsPage() {
    void browser.runtime.openOptionsPage();
  }

  return (
    <div
      className="flex max-h-[520px] w-full flex-col overflow-hidden"
      style={{ backgroundColor: "var(--bg)", color: "var(--text)" }}
    >
      {/* Screen-reader live region for copy/success/error announcements */}
      <div className="sr-only" role="status" aria-live="polite">
        {announcement}
      </div>

      {/* Header */}
      <header
        className="flex shrink-0 items-center justify-between gap-2 border-b px-3.5 py-2.5"
        style={{
          backgroundColor: "var(--surface)",
          borderColor: "var(--border)",
        }}
      >
        <div className="flex min-w-0 items-center gap-2">
          <BrandIcon />
          <span className="truncate text-sm font-semibold tracking-tight">
            SJr Short
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {activeConnection && !activeConnection.expired && workspaces.length > 0 ? (
            <label className="sr-only" htmlFor="popup-workspace-select">
              Workspace
            </label>
          ) : null}
          {activeConnection && !activeConnection.expired && workspaces.length > 0 ? (
            <select
              id="popup-workspace-select"
              aria-label="Workspace"
              value={activeConnection.workspaceId}
              onChange={(e) => void handleWorkspaceChange(e.target.value)}
              className="h-8 max-w-[138px] truncate rounded-[8px] border px-2 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500"
              style={{
                backgroundColor: "var(--bg)",
                borderColor: "var(--border)",
                color: "var(--text)",
              }}
            >
              {workspaces.map((ws) => {
                const connected = Boolean(
                  storeState?.connections[ws.id] &&
                    !storeState.connections[ws.id]?.expired,
                );
                return (
                  <option key={ws.id} value={ws.id}>
                    {ws.name}
                    {connected ? "" : " (Connect…)"}
                  </option>
                );
              })}
            </select>
          ) : null}
          <button
            type="button"
            onClick={openOptionsPage}
            aria-label="Extension settings"
            title="Settings"
            className="inline-flex h-8 w-8 items-center justify-center rounded-[8px] border transition-colors hover:opacity-85 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            style={{
              backgroundColor: "var(--bg)",
              borderColor: "var(--border)",
              color: "var(--muted)",
            }}
          >
            <Settings className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Scrollable body */}
      <main className="flex-1 space-y-3 overflow-y-auto px-3.5 py-3">
        {loading ? (
          <div className="space-y-2.5 py-4" aria-label="Loading">
            <div className="h-9 w-full animate-pulse rounded-[8px] bg-slate-200 dark:bg-slate-800" />
            <div className="h-10 w-full animate-pulse rounded-[8px] bg-slate-200 dark:bg-slate-800" />
          </div>
        ) : !activeConnection ? (
          /* Not Signed In State */
          <section
            className="space-y-3 rounded-[12px] border p-4 text-center"
            style={{
              backgroundColor: "var(--surface)",
              borderColor: "var(--border)",
            }}
          >
            <h1 className="text-sm font-semibold">
              Connect your SJr Short account
            </h1>
            <p className="text-xs" style={{ color: "var(--muted)" }}>
              Sign in with Google via a scoped extension key to shorten tabs,
              generate QR codes, and sync recent links.
            </p>
            {errorBanner ? (
              <p
                role="alert"
                className="rounded-[8px] border border-red-500/30 bg-red-500/10 p-2 text-xs text-red-600 dark:text-red-400"
              >
                {errorBanner.message}
              </p>
            ) : null}
            <button
              type="button"
              disabled={connecting}
              onClick={() => void handleConnect()}
              className="inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-[8px] px-4 text-sm font-semibold text-white transition-opacity hover:opacity-95 disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2"
              style={{ backgroundColor: "var(--primary)" }}
            >
              {connecting ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : null}
              <span>{connecting ? "Connecting…" : t("connectCta")}</span>
            </button>
          </section>
        ) : activeConnection.expired ? (
          /* Session Expired (401) State */
          <section
            role="alert"
            className="space-y-3 rounded-[12px] border border-amber-500/40 bg-amber-500/10 p-4 text-center"
          >
            <AlertCircle
              className="mx-auto h-6 w-6 text-amber-500"
              aria-hidden="true"
            />
            <div>
              <h1 className="text-sm font-semibold">{t("reconnectCta")}</h1>
              <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>
                Your API key for{" "}
                <strong>{activeConnection.workspaceName}</strong> was revoked or
                expired. Reconnect to continue shortening links.
              </p>
            </div>
            <button
              type="button"
              disabled={connecting}
              onClick={() => void handleConnect(activeConnection.workspaceSlug)}
              className="inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-[8px] px-4 text-sm font-semibold text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              style={{ backgroundColor: "var(--primary)" }}
            >
              {connecting ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{connecting ? "Reconnecting…" : "Reconnect account"}</span>
            </button>
          </section>
        ) : (
          <>
            {/* Unsupported browser URL notice */}
            {unsupportedTabUrl ? (
              <div
                role="status"
                className="flex items-start gap-2 rounded-[8px] border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs"
              >
                <AlertCircle
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500"
                  aria-hidden="true"
                />
                <span>
                  This browser page (
                  <code className="font-mono-code">
                    {unsupportedTabUrl.split(":")[0]}:
                  </code>
                  ) cannot be shortened. Paste any{" "}
                  <code className="font-mono-code">https://</code> URL below.
                </span>
              </div>
            ) : null}

            {/* Duplicate destination banner */}
            {existingMatch && !resultLink ? (
              <div
                className="flex flex-col gap-2 rounded-[10px] border border-cyan-500/40 bg-cyan-500/10 p-2.5 text-xs"
                role="status"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">
                    Already shortened in this workspace
                  </span>
                  <span className="font-mono-code truncate text-[11px] opacity-85">
                    {existingMatch.short_url.replace(/^https?:\/\//, "")}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleUseExisting()}
                  className="inline-flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-[8px] border border-cyan-500/40 bg-white/80 px-3 text-xs font-semibold text-slate-900 hover:bg-white dark:bg-slate-900/80 dark:text-slate-100"
                >
                  <Sparkles className="h-3.5 w-3.5 text-cyan-500" />
                  <span>{t("useExistingButton")}</span>
                </button>
              </div>
            ) : null}

            {/* Shorten Form */}
            <form onSubmit={(e) => void handleShortenSubmit(e)} className="space-y-2.5">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="popup-destination-url"
                    className="text-xs font-medium"
                  >
                    Destination URL
                  </label>
                  {pageTitle ? (
                    <span
                      className="max-w-[180px] truncate text-[11px]"
                      style={{ color: "var(--muted)" }}
                      title={pageTitle}
                    >
                      {pageTitle}
                    </span>
                  ) : null}
                </div>
                <input
                  id="popup-destination-url"
                  type="url"
                  required
                  value={urlInput}
                  onChange={(e) => {
                    setUrlInput(e.target.value);
                    setErrorBanner(null);
                  }}
                  placeholder="https://example.com/article"
                  className="mt-1 h-10 w-full rounded-[8px] border px-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  style={{
                    backgroundColor: "var(--surface)",
                    borderColor: "var(--border)",
                    color: "var(--text)",
                  }}
                />
              </div>

              {/* Optional customizations toggle */}
              <button
                type="button"
                aria-expanded={showOptions}
                onClick={() => setShowOptions((v) => !v)}
                className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium hover:underline focus:outline-none focus:ring-2 focus:ring-indigo-500"
                style={{ color: "var(--muted)" }}
              >
                {showOptions ? (
                  <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>Custom alias, domain &amp; tag</span>
              </button>

              {showOptions ? (
                <div
                  className="grid grid-cols-1 gap-2 rounded-[10px] border p-2.5"
                  style={{
                    backgroundColor: "var(--surface)",
                    borderColor: "var(--border)",
                  }}
                >
                  <div>
                    <label
                      htmlFor="popup-domain-select"
                      className="block text-[11px] font-medium"
                      style={{ color: "var(--muted)" }}
                    >
                      Domain
                    </label>
                    <select
                      id="popup-domain-select"
                      value={selectedDomain}
                      onChange={(e) => setSelectedDomain(e.target.value)}
                      className="mt-1 h-9 w-full rounded-[8px] border px-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      style={{
                        backgroundColor: "var(--bg)",
                        borderColor: "var(--border)",
                        color: "var(--text)",
                      }}
                    >
                      <option value="">
                        Default ({new URL(getApiBaseUrl()).hostname})
                      </option>
                      {domains.map((d) => (
                        <option key={d.id} value={d.hostname}>
                          {d.hostname}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label
                        htmlFor="popup-alias-input"
                        className="block text-[11px] font-medium"
                        style={{ color: "var(--muted)" }}
                      >
                        Custom back-half
                      </label>
                      <input
                        id="popup-alias-input"
                        type="text"
                        value={aliasInput}
                        onChange={(e) => setAliasInput(e.target.value)}
                        placeholder="my-link"
                        maxLength={32}
                        className="font-mono-code mt-1 h-9 w-full rounded-[8px] border px-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        style={{
                          backgroundColor: "var(--bg)",
                          borderColor: "var(--border)",
                          color: "var(--text)",
                        }}
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="popup-tag-select"
                        className="block text-[11px] font-medium"
                        style={{ color: "var(--muted)" }}
                      >
                        Tag
                      </label>
                      <select
                        id="popup-tag-select"
                        value={selectedTag}
                        onChange={(e) => setSelectedTag(e.target.value)}
                        className="mt-1 h-9 w-full rounded-[8px] border px-2 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        style={{
                          backgroundColor: "var(--bg)",
                          borderColor: "var(--border)",
                          color: "var(--text)",
                        }}
                      >
                        <option value="">None</option>
                        {tags.map((tag) => (
                          <option key={tag.id} value={tag.name}>
                            {tag.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              ) : null}

              {/* Error banners (offline, rate-limited, upgrade-required, validation) */}
              {errorBanner ? (
                <div
                  role="alert"
                  className="space-y-1.5 rounded-[8px] border border-red-500/35 bg-red-500/10 p-2.5 text-xs text-red-700 dark:text-red-300"
                >
                  <div className="flex items-start gap-2">
                    {errorBanner.kind === "offline" ? (
                      <WifiOff className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    )}
                    <span>
                      {errorBanner.message}
                      {errorBanner.kind === "rate_limited" &&
                      errorBanner.retryAfterSeconds
                        ? ` Try again in ${errorBanner.retryAfterSeconds}s.`
                        : ""}
                    </span>
                  </div>
                  {errorBanner.kind === "upgrade_required" ? (
                    <button
                      type="button"
                      onClick={() =>
                        openExternal(
                          getBillingUrl(activeConnection.workspaceSlug),
                        )
                      }
                      className="inline-flex items-center gap-1 font-semibold underline"
                    >
                      <span>
                        Upgrade to {errorBanner.requiredPlan ?? "Pro"}
                      </span>
                      <ExternalLink className="h-3 w-3" />
                    </button>
                  ) : null}
                </div>
              ) : null}

              <button
                type="submit"
                disabled={shortening || !urlInput.trim()}
                className="inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-[8px] px-4 text-sm font-semibold text-white transition-opacity hover:opacity-95 disabled:opacity-55 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-1"
                style={{ backgroundColor: "var(--primary)" }}
              >
                {shortening ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : null}
                <span>{shortening ? "Shortening…" : t("shortenButton")}</span>
              </button>
            </form>

            {/* Result Card */}
            {resultLink ? (
              <section
                aria-label="Shortened link result"
                className="space-y-2.5 rounded-[12px] border p-3"
                style={{
                  backgroundColor: "var(--surface)",
                  borderColor: "var(--primary)",
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <a
                    href={resultLink.short_url}
                    onClick={(e) => {
                      e.preventDefault();
                      openExternal(resultLink.short_url);
                    }}
                    className="font-mono-code truncate text-base font-bold hover:underline"
                    style={{ color: "var(--primary)" }}
                  >
                    {resultLink.short_url.replace(/^https?:\/\//, "")}
                  </a>
                  <button
                    type="button"
                    onClick={() => void copyText(resultLink.short_url, "result")}
                    className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-[8px] px-2.5 text-xs font-semibold text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    style={{
                      backgroundColor:
                        copiedId === "result"
                          ? "var(--success)"
                          : "var(--primary)",
                    }}
                  >
                    {copiedId === "result" ? (
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>
                      {copiedId === "result"
                        ? t("copiedLabel")
                        : t("copyButton")}
                    </span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowQr((v) => !v)}
                    className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border px-2.5 text-xs font-medium hover:opacity-85 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    style={{
                      backgroundColor: "var(--bg)",
                      borderColor: "var(--border)",
                      color: "var(--text)",
                    }}
                  >
                    <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{showQr ? "Hide QR" : "QR code"}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      openExternal(
                        `${getDashboardUrl(activeConnection.workspaceSlug)}/links/${resultLink.id}`,
                      )
                    }
                    className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border px-2.5 text-xs font-medium hover:opacity-85 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    style={{
                      backgroundColor: "var(--bg)",
                      borderColor: "var(--border)",
                      color: "var(--text)",
                    }}
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Open in dashboard</span>
                  </button>
                </div>

                {showQr ? (
                  <div className="flex flex-col items-center gap-2 rounded-[8px] bg-white p-3">
                    <div
                      ref={qrContainerRef}
                      className="flex h-[152px] w-[152px] items-center justify-center"
                      aria-label={`QR code for ${resultLink.short_url}`}
                    />
                    <button
                      type="button"
                      onClick={() => void handleDownloadQrPng()}
                      className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border border-slate-200 px-3 text-xs font-medium text-slate-900 hover:bg-slate-50"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Download PNG</span>
                    </button>
                  </div>
                ) : null}
              </section>
            ) : null}

            {/* Recent Links (Last 10) */}
            <section aria-label="Recent links" className="space-y-2 pt-1">
              <div className="flex items-center justify-between">
                <h2
                  className="text-[11px] font-semibold uppercase tracking-wider"
                  style={{ color: "var(--muted)" }}
                >
                  Recent links
                </h2>
                <button
                  type="button"
                  onClick={() =>
                    openExternal(getDashboardUrl(activeConnection.workspaceSlug))
                  }
                  className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium hover:underline"
                  style={{ color: "var(--primary)" }}
                >
                  <span>Dashboard</span>
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>

              {recentLinks.length === 0 ? (
                <p
                  className="rounded-[10px] border px-3 py-3 text-center text-xs"
                  style={{
                    backgroundColor: "var(--surface)",
                    borderColor: "var(--border)",
                    color: "var(--muted)",
                  }}
                >
                  No recent links yet. Shorten your first URL above!
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {recentLinks.slice(0, 10).map((item) => (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-2 rounded-[8px] border px-2.5 py-2"
                      style={{
                        backgroundColor: "var(--surface)",
                        borderColor: "var(--border)",
                      }}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono-code truncate text-xs font-semibold">
                            {item.short_url.replace(/^https?:\/\//, "")}
                          </span>
                          <span
                            className="shrink-0 text-[10px]"
                            style={{ color: "var(--muted)" }}
                          >
                            {item.click_count} clicks
                          </span>
                        </div>
                        <p
                          className="truncate text-[11px]"
                          style={{ color: "var(--muted)" }}
                          title={item.long_url}
                        >
                          {item.title || item.long_url}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          void copyText(item.short_url, `recent-${item.id}`)
                        }
                        aria-label={`Copy ${item.short_url}`}
                        className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[8px] border hover:opacity-85 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        style={{
                          backgroundColor:
                            copiedId === `recent-${item.id}`
                              ? "var(--success)"
                              : "var(--bg)",
                          borderColor: "var(--border)",
                          color:
                            copiedId === `recent-${item.id}`
                              ? "#ffffff"
                              : "var(--text)",
                        }}
                      >
                        {copiedId === `recent-${item.id}` ? (
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}

