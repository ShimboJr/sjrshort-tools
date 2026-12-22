import {
  CheckCircle2,
  ExternalLink,
  Keyboard,
  Loader2,
  LogOut,
  Plus,
  Shield,
} from "lucide-react";
import { useEffect, useState } from "react";
import { browser } from "wxt/browser";
import {
  getApiBaseUrl,
  getDashboardUrl,
  getPrivacyUrl,
} from "../../lib/config";
import { ExtensionStorage } from "../../lib/storage";
import { applyExtensionTheme } from "../../lib/theme";
import type {
  BackgroundResponse,
  ExtensionStorageState,
  ExtensionThemeMode,
} from "../../lib/types";

const storage = new ExtensionStorage();

export function OptionsApp() {
  const [state, setState] = useState<ExtensionStorageState | null>(null);
  const [notifGranted, setNotifGranted] = useState(false);
  const [busyWorkspaceId, setBusyWorkspaceId] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const s = await storage.getState();
      setState(s);
      applyExtensionTheme(s.settings.theme);

      try {
        const hasNotif = await browser.permissions.contains({
          permissions: ["notifications"],
        });
        setNotifGranted(Boolean(hasNotif));
      } catch {
        setNotifGranted(false);
      }
    })();
  }, []);

  if (!state) {
    return (
      <div className="mx-auto max-w-2xl px-6 py-10">
        <div className="h-8 w-48 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
      </div>
    );
  }

  const connections = Object.values(state.connections);
  const activeConn =
    (state.activeWorkspaceId && state.connections[state.activeWorkspaceId]) ||
    connections[0] ||
    null;
  const activeDomains = activeConn
    ? (state.domainsByWorkspace[activeConn.workspaceId] ?? [])
    : [];
  const activeDefaultDomain = activeConn
    ? (state.settings.defaultDomainByWorkspace[activeConn.workspaceId] ?? "")
    : "";

  async function handleConnect(workspaceSlug?: string) {
    setConnecting(true);
    setStatusMessage(null);
    try {
      const res = (await browser.runtime.sendMessage({
        type: "START_AUTH_HANDOFF",
        workspaceSlug,
      })) as BackgroundResponse;
      if (res?.ok && res.connection) {
        const fresh = await storage.getState();
        setState(fresh);
        setStatusMessage(`Connected to ${res.connection.workspaceName}.`);
      } else {
        setStatusMessage(
          res?.ok === false ? res.message : "Authorization was cancelled.",
        );
      }
    } finally {
      setConnecting(false);
    }
  }

  async function handleSignOut(workspaceId: string) {
    setBusyWorkspaceId(workspaceId);
    setStatusMessage(null);
    try {
      await browser.runtime.sendMessage({
        type: "SIGN_OUT_WORKSPACE",
        workspaceId,
      });
      const fresh = await storage.getState();
      setState(fresh);
      setStatusMessage("Signed out and revoked extension API key.");
    } finally {
      setBusyWorkspaceId(null);
    }
  }

  async function handleToggleAutoCopy(checked: boolean) {
    const next = await storage.updateSettings({ autoCopy: checked });
    setState(next);
    setStatusMessage(
      checked ? "Auto-copy enabled." : "Auto-copy disabled.",
    );
  }

  async function handleToggleNotifications(checked: boolean) {
    if (checked && !notifGranted) {
      try {
        const granted = await browser.permissions.request({
          permissions: ["notifications"],
        });
        setNotifGranted(Boolean(granted));
        if (!granted) {
          setStatusMessage(
            "Browser notification permission was declined. Badge flash will be used instead.",
          );
          return;
        }
      } catch {
        setStatusMessage("Could not request notification permission.");
        return;
      }
    }
    const next = await storage.updateSettings({ showNotifications: checked });
    setState(next);
    setStatusMessage(
      checked ? "Desktop notifications enabled." : "Desktop notifications disabled.",
    );
  }

  async function handleThemeChange(theme: ExtensionThemeMode) {
    const next = await storage.updateSettings({ theme });
    setState(next);
    applyExtensionTheme(theme);
    setStatusMessage(`Theme set to ${theme}.`);
  }

  async function handleDefaultDomainChange(hostname: string) {
    if (!activeConn) return;
    const next = await storage.setWorkspaceDefaultDomain(
      activeConn.workspaceId,
      hostname || null,
    );
    setState(next);
    setStatusMessage(
      hostname
        ? `Default domain set to ${hostname}.`
        : "Default domain reset to platform default.",
    );
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-8 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b pb-5" style={{ borderColor: "var(--border)" }}>
        <div className="flex items-center gap-3">
          <svg
            width={40}
            height={40}
            viewBox="0 0 48 48"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
            className="shrink-0"
          >
            <defs>
              <linearGradient
                id="ext-opt-bg"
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
                id="ext-opt-glow"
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
                id="ext-opt-link"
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
            <rect
              x="2"
              y="2"
              width="44"
              height="44"
              rx="12"
              fill="url(#ext-opt-bg)"
            />
            <rect
              x="2"
              y="2"
              width="44"
              height="44"
              rx="12"
              fill="url(#ext-opt-glow)"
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
              stroke="url(#ext-opt-link)"
              strokeWidth="4.3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <div>
            <h1 className="text-xl font-bold tracking-tight">
              SJr Short Extension
            </h1>
            <p className="text-xs" style={{ color: "var(--muted)" }}>
              Connected to{" "}
              <code className="font-mono-code">{getApiBaseUrl()}</code>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <a
            href={getDashboardUrl(activeConn?.workspaceSlug)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-9 items-center gap-1.5 rounded-[8px] border px-3 text-xs font-medium hover:opacity-85"
            style={{
              backgroundColor: "var(--surface)",
              borderColor: "var(--border)",
              color: "var(--text)",
            }}
          >
            <span>Open Dashboard</span>
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </div>
      </header>

      {statusMessage ? (
        <div
          role="status"
          aria-live="polite"
          className="mt-5 flex items-center gap-2 rounded-[10px] border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2.5 text-xs font-medium text-emerald-700 dark:text-emerald-300"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{statusMessage}</span>
        </div>
      ) : null}

      <main className="mt-6 space-y-6">
        {/* Connected Workspaces */}
        <section
          className="rounded-[12px] border p-5"
          style={{
            backgroundColor: "var(--surface)",
            borderColor: "var(--border)",
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold">Connected account</h2>
              <p className="text-xs" style={{ color: "var(--muted)" }}>
                Each workspace uses a dedicated scoped API key stored locally on
                this device only.
              </p>
            </div>
            <button
              type="button"
              disabled={connecting}
              onClick={() => void handleConnect()}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-[8px] px-3 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-60"
              style={{ backgroundColor: "var(--primary)" }}
            >
              {connecting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Plus className="h-3.5 w-3.5" />
              )}
              <span>
                {connections.length > 0
                  ? "Connect workspace"
                  : "Connect SJr Short"}
              </span>
            </button>
          </div>

          {connections.length === 0 ? (
            <p className="mt-4 text-xs" style={{ color: "var(--muted)" }}>
              No workspace connected yet. Click{" "}
              <strong>Connect SJr Short</strong> to authorize the extension.
            </p>
          ) : (
            <ul className="mt-4 space-y-2.5">
              {connections.map((conn) => (
                <li
                  key={conn.workspaceId}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border p-3.5"
                  style={{
                    backgroundColor: "var(--bg)",
                    borderColor: "var(--border)",
                  }}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold">{conn.workspaceName}</span>
                      {conn.expired ? (
                        <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-600 dark:text-amber-400">
                          Session expired
                        </span>
                      ) : (
                        <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                          Connected
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs" style={{ color: "var(--muted)" }}>
                      {conn.userEmail} · Key{" "}
                      <code className="font-mono-code">{conn.keyPrefix}…</code>
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={busyWorkspaceId === conn.workspaceId}
                    onClick={() => void handleSignOut(conn.workspaceId)}
                    className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-[8px] border border-red-500/35 px-3 text-xs font-medium text-red-600 hover:bg-red-500/10 disabled:opacity-60 dark:text-red-400"
                  >
                    {busyWorkspaceId === conn.workspaceId ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <LogOut className="h-3.5 w-3.5" />
                    )}
                    <span>Sign out</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Preferences */}
        <section
          className="space-y-4 rounded-[12px] border p-5"
          style={{
            backgroundColor: "var(--surface)",
            borderColor: "var(--border)",
          }}
        >
          <h2 className="text-base font-semibold">Preferences</h2>

          {activeConn ? (
            <div className="space-y-1.5">
              <label
                htmlFor="opt-default-domain"
                className="block text-xs font-medium"
              >
                Default domain ({activeConn.workspaceName})
              </label>
              <select
                id="opt-default-domain"
                value={activeDefaultDomain}
                onChange={(e) => void handleDefaultDomainChange(e.target.value)}
                className="h-10 w-full rounded-[8px] border px-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                style={{
                  backgroundColor: "var(--bg)",
                  borderColor: "var(--border)",
                  color: "var(--text)",
                }}
              >
                <option value="">
                  Workspace / platform default ({new URL(getApiBaseUrl()).hostname})
                </option>
                {activeDomains.map((d) => (
                  <option key={d.id} value={d.hostname}>
                    {d.hostname}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          <div className="flex items-center justify-between gap-4 border-t pt-4" style={{ borderColor: "var(--border)" }}>
            <div>
              <label htmlFor="opt-autocopy" className="text-sm font-medium">
                Auto-copy short links
              </label>
              <p className="text-xs" style={{ color: "var(--muted)" }}>
                Automatically copy newly shortened links to your clipboard.
              </p>
            </div>
            <input
              id="opt-autocopy"
              type="checkbox"
              checked={state.settings.autoCopy}
              onChange={(e) => void handleToggleAutoCopy(e.target.checked)}
              className="h-4 w-4 accent-indigo-600"
            />
          </div>

          <div className="flex items-center justify-between gap-4 border-t pt-4" style={{ borderColor: "var(--border)" }}>
            <div>
              <label htmlFor="opt-notifications" className="text-sm font-medium">
                Show notifications on quick shorten
              </label>
              <p className="text-xs" style={{ color: "var(--muted)" }}>
                Optional browser permission. Displays a confirmation toast for
                context-menu and shortcut actions (falls back to a green badge
                check if off).
              </p>
            </div>
            <input
              id="opt-notifications"
              type="checkbox"
              checked={state.settings.showNotifications && notifGranted}
              onChange={(e) => void handleToggleNotifications(e.target.checked)}
              className="h-4 w-4 accent-indigo-600"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 border-t pt-4" style={{ borderColor: "var(--border)" }}>
            <div>
              <label htmlFor="opt-theme" className="text-sm font-medium">
                Theme
              </label>
              <p className="text-xs" style={{ color: "var(--muted)" }}>
                Follow your OS theme or pick light / dark explicitly.
              </p>
            </div>
            <select
              id="opt-theme"
              value={state.settings.theme}
              onChange={(e) =>
                void handleThemeChange(e.target.value as ExtensionThemeMode)
              }
              className="h-9 rounded-[8px] border px-3 text-xs font-medium"
              style={{
                backgroundColor: "var(--bg)",
                borderColor: "var(--border)",
                color: "var(--text)",
              }}
            >
              <option value="system">System</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </div>
        </section>

        {/* Shortcut & Privacy */}
        <section
          className="space-y-3 rounded-[12px] border p-5"
          style={{
            backgroundColor: "var(--surface)",
            borderColor: "var(--border)",
          }}
        >
          <div className="flex items-start gap-2.5">
            <Keyboard className="mt-0.5 h-4 w-4 shrink-0" style={{ color: "var(--primary)" }} />
            <div className="text-xs">
              <p className="font-semibold">Keyboard shortcut</p>
              <p className="mt-0.5" style={{ color: "var(--muted)" }}>
                Press <code className="font-mono-code">Ctrl+Shift+S</code> (
                <code className="font-mono-code">Cmd+Shift+S</code> on macOS) to
                shorten and copy the active tab immediately. Remap anytime in
                your browser&apos;s extension shortcuts settings.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2.5 border-t pt-3" style={{ borderColor: "var(--border)" }}>
            <Shield className="mt-0.5 h-4 w-4 shrink-0" style={{ color: "var(--primary)" }} />
            <div className="text-xs">
              <p className="font-semibold">Privacy &amp; security</p>
              <p className="mt-0.5" style={{ color: "var(--muted)" }}>
                This extension never reads your browsing history and injects no
                scripts into web pages. Only URLs you explicitly shorten are
                sent to SJr Short.{" "}
                <a
                  href={getPrivacyUrl()}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium underline"
                  style={{ color: "var(--primary)" }}
                >
                  Read Privacy Policy
                </a>
                .
              </p>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}

