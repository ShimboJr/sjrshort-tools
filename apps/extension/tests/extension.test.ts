import {
  buildExtensionAuthRedirectUrl,
  extractUrlFromSelection,
  isUnsupportedBrowserUrl,
  parseExtensionAuthCallbackUrl,
  validateExtensionRedirectUri,
  validateExtensionStateNonce,
  validateShortenUrl,
  type Link,
} from "@sjr-short/shared";
import { describe, expect, it, vi } from "vitest";
import { ExtensionApiClient, ExtensionApiError } from "../lib/api";
import {
  CONTEXT_MENU_IDS,
  handleContextMenuClick,
  runExtensionAuthHandoff,
  type BrowserActionEffects,
} from "../lib/context-handlers";
import {
  createInMemoryStorageAdapter,
  ExtensionStorage,
} from "../lib/storage";

const SAMPLE_LINK: Link = {
  id: 42,
  code: "abc1234",
  short_url: "https://sjrshort.com/abc1234",
  long_url: "https://example.com/guide",
  title: "Example Guide",
  status: "active",
  tags: ["docs"],
  created_at: "2026-12-07T00:00:00.000Z",
  expires_at: null,
  click_count: 3,
};

describe("Shared URL validator & selection extractor", () => {
  it("accepts valid http/https URLs and normalizes bare hostnames", () => {
    const res = validateShortenUrl("example.com/docs");
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.url).toBe("https://example.com/docs");
    }
  });

  it("rejects browser internal schemes, javascript:, file:, credentials, IPs, and shorteners", () => {
    expect(isUnsupportedBrowserUrl("chrome://extensions")).toBe(true);
    expect(isUnsupportedBrowserUrl("about:blank")).toBe(true);
    expect(isUnsupportedBrowserUrl("file:///C:/secret.txt")).toBe(true);
    expect(isUnsupportedBrowserUrl("https://example.com")).toBe(false);

    expect(validateShortenUrl("javascript:alert(1)").ok).toBe(false);
    expect(validateShortenUrl("https://user:pass@example.com").ok).toBe(false);
    expect(validateShortenUrl("http://127.0.0.1:8080/admin").ok).toBe(false);
    expect(validateShortenUrl("https://bit.ly/abc123").ok).toBe(false);
    expect(
      validateShortenUrl("https://go.acme.com/x", {
        ownHosts: ["go.acme.com"],
      }).ok,
    ).toBe(false);
    expect(
      validateShortenUrl(`https://example.com/${"a".repeat(2050)}`).ok,
    ).toBe(false);
  });

  it("extracts URLs from selected text and rejects non-URL prose", () => {
    const ok1 = extractUrlFromSelection("  (https://example.com/hello.) ");
    expect(ok1.ok).toBe(true);
    if (ok1.ok) expect(ok1.url).toBe("https://example.com/hello");

    const ok2 = extractUrlFromSelection("Check out https://example.org/p15 now!");
    expect(ok2.ok).toBe(true);
    if (ok2.ok) expect(ok2.url).toBe("https://example.org/p15");

    expect(extractUrlFromSelection("just some random words").ok).toBe(false);
  });
});

describe("Auth handoff redirect_uri & state validation", () => {
  const validChromeRedirect =
    "https://abcdefghijklmnopabcdefghijklmnop.chromiumapp.org/callback";
  const validFirefoxRedirect =
    "https://0123456789abcdef0123456789abcdef01234567.extensions.allizom.org/callback";

  it("accepts official Chrome/Edge and Firefox identity redirect origins", () => {
    expect(
      validateExtensionRedirectUri(validChromeRedirect, {
        officialChromiumIds: ["abcdefghijklmnopabcdefghijklmnop"],
      }),
    ).toMatchObject({
      ok: true,
      browser: "chromium",
    });
    expect(
      validateExtensionRedirectUri(validFirefoxRedirect, {
        officialFirefoxIds: ["0123456789abcdef0123456789abcdef01234567"],
      }),
    ).toMatchObject({
      ok: true,
      browser: "firefox",
    });
  });

  it("rejects arbitrary domains, http, credentials, fragments, and malformed state nonces", () => {
    expect(validateExtensionRedirectUri("https://evil.example.com/cb").ok).toBe(
      false,
    );
    expect(
      validateExtensionRedirectUri(
        "http://abcdefghijklmnopqrstuvwxyzabcdef.chromiumapp.org/callback",
      ).ok,
    ).toBe(false);
    expect(
      validateExtensionRedirectUri(
        "https://user:pass@abcdefghijklmnopqrstuvwxyzabcdef.chromiumapp.org/cb",
      ).ok,
    ).toBe(false);
    expect(
      validateExtensionRedirectUri(`${validChromeRedirect}#leak=1`).ok,
    ).toBe(false);
    expect(validateExtensionRedirectUri("javascript:alert(1)").ok).toBe(false);

    expect(validateExtensionStateNonce("short").ok).toBe(false);
    expect(validateExtensionStateNonce("valid_state_nonce_123456").ok).toBe(
      true,
    );
  });

  it("delivers token strictly in URL fragment and rejects mismatched state", () => {
    const state = "a1b2c3d4e5f6g7h8i9j0";
    const built = buildExtensionAuthRedirectUrl(validChromeRedirect, {
      token: "sjr_live_secret_token",
      keyId: 7,
      keyPrefix: "sjr_live_ab",
      workspaceId: "ws-1",
      workspaceSlug: "acme",
      workspaceName: "Acme",
      userEmail: "ada@example.com",
      defaultDomainId: null,
      state,
    });

    const parsedUrl = new URL(built);
    expect(parsedUrl.search).toBe("");
    expect(parsedUrl.hash).toContain("token=sjr_live_secret_token");

    const ok = parseExtensionAuthCallbackUrl(built, state);
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.payload.token).toBe("sjr_live_secret_token");
      expect(ok.payload.keyId).toBe(7);
    }

    const wrongState = parseExtensionAuthCallbackUrl(built, "different_state_123456");
    expect(wrongState.ok).toBe(false);
    if (!wrongState.ok) expect(wrongState.code).toBe("STATE_MISMATCH");
  });

  it("runs full identity handoff and saves token to storage.local", async () => {
    const storage = new ExtensionStorage(createInMemoryStorageAdapter());
    const result = await runExtensionAuthHandoff({
      baseUrl: "https://sjrshort.com",
      storage,
      identity: {
        getRedirectURL: () => validChromeRedirect,
        launchWebAuthFlow: async ({ url }) => {
          const authUrl = new URL(url);
          const state = authUrl.searchParams.get("state")!;
          return buildExtensionAuthRedirectUrl(validChromeRedirect, {
            token: "sjr_live_ext_token",
            keyId: 99,
            keyPrefix: "sjr_live_ex",
            workspaceId: "ws-1",
            workspaceSlug: "personal",
            workspaceName: "Personal",
            userEmail: "dev@example.com",
            defaultDomainId: null,
            state,
          });
        },
      },
    });

    expect(result.ok).toBe(true);
    const active = await storage.getActiveConnection();
    expect(active?.apiKey).toBe("sjr_live_ext_token");
    expect(active?.keyId).toBe(99);
  });
});

describe("ExtensionApiClient", () => {
  it("attaches Bearer token, omit credentials, Idempotency-Key, and retries transient 502 once", async () => {
    let calls = 0;
    const seenKeys = new Set<string>();
    const fetchMock = vi.fn(async (_url: unknown, init?: RequestInit) => {
      calls += 1;
      const headers = init?.headers as Record<string, string>;
      expect(headers.Authorization).toBe("Bearer sjr_test_key");
      expect(init?.credentials).toBe("omit");
      expect(headers["Idempotency-Key"]).toMatch(/^ext_/);
      seenKeys.add(headers["Idempotency-Key"]!);

      if (calls === 1) {
        return new Response(
          JSON.stringify({ error: { code: "BAD_GATEWAY", message: "Retry" } }),
          { status: 502, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify(SAMPLE_LINK), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const client = new ExtensionApiClient({
      baseUrl: "https://sjrshort.com",
      apiKey: "sjr_test_key",
      fetchImpl: fetchMock,
    });

    const created = await client.createShortLink({
      url: "https://example.com/guide",
    });
    expect(created.short_url).toBe("https://sjrshort.com/abc1234");
    expect(calls).toBe(2);
    expect(seenKeys.size).toBe(1);
  });

  it("triggers onUnauthorized on 401 and classifies 402 upgrade_required & 429 rate_limited", async () => {
    const onUnauthorized = vi.fn();
    const client401 = new ExtensionApiClient({
      baseUrl: "https://sjrshort.com",
      apiKey: "revoked_key",
      onUnauthorized,
      fetchImpl: (async () =>
        new Response(
          JSON.stringify({
            error: { code: "INVALID_API_KEY", message: "Revoked" },
          }),
          { status: 401, headers: { "Content-Type": "application/json" } },
        )) as unknown as typeof fetch,
    });

    await expect(client401.getRecentLinks()).rejects.toMatchObject({
      kind: "unauthorized",
      status: 401,
    });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);

    const client402 = new ExtensionApiClient({
      baseUrl: "https://sjrshort.com",
      apiKey: "valid_key",
      fetchImpl: (async () =>
        new Response(
          JSON.stringify({
            error: {
              code: "UPGRADE_REQUIRED",
              message: "Monthly limit reached",
              requiredPlan: "pro",
            },
          }),
          { status: 402, headers: { "Content-Type": "application/json" } },
        )) as unknown as typeof fetch,
    });

    await expect(
      client402.createShortLink({ url: "https://example.com/a" }),
    ).rejects.toMatchObject({
      kind: "upgrade_required",
      requiredPlan: "pro",
    });

    const client429 = new ExtensionApiClient({
      baseUrl: "https://sjrshort.com",
      apiKey: "valid_key",
      fetchImpl: (async () =>
        new Response(
          JSON.stringify({
            error: { code: "RATE_LIMITED", message: "Too many requests" },
          }),
          {
            status: 429,
            headers: {
              "Content-Type": "application/json",
              "Retry-After": "45",
            },
          },
        )) as unknown as typeof fetch,
    });

    try {
      await client429.getRecentLinks();
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(ExtensionApiError);
      expect((err as ExtensionApiError).kind).toBe("rate_limited");
      expect((err as ExtensionApiError).retryAfterSeconds).toBe(45);
    }
  });
});

describe("Context menu handlers & badge/clipboard/notification effects", () => {
  function createEffects(): BrowserActionEffects & {
    copied: string[];
    badges: Array<{ text: string; color: string; ms?: number }>;
    notifs: Array<{ title: string; message: string }>;
  } {
    const copied: string[] = [];
    const badges: Array<{ text: string; color: string; ms?: number }> = [];
    const notifs: Array<{ title: string; message: string }> = [];
    return {
      copied,
      badges,
      notifs,
      copyToClipboard: async (text) => {
        copied.push(text);
        return true;
      },
      flashBadge: async (text, color, ms) => {
        badges.push({ text, color, ms });
      },
      notify: async (title, message) => {
        notifs.push({ title, message });
      },
    };
  }

  async function seedStorage(): Promise<ExtensionStorage> {
    const storage = new ExtensionStorage(createInMemoryStorageAdapter());
    await storage.saveConnection({
      apiKey: "sjr_live_abc",
      keyId: 10,
      keyPrefix: "sjr_live_ab",
      workspaceId: "ws-1",
      workspaceSlug: "acme",
      workspaceName: "Acme",
      userEmail: "ada@example.com",
      defaultDomainId: null,
      connectedAt: new Date().toISOString(),
    });
    return storage;
  }

  it("handles 'Shorten this link' -> creates short link, copies, flashes green check for 2s, notifies", async () => {
    const storage = await seedStorage();
    const effects = createEffects();
    const fetchMock = (async (url: string, init?: RequestInit) => {
      if (init?.method === "GET" && url.includes("long_url=")) {
        return new Response(JSON.stringify({ data: [], next_cursor: null }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify(SAMPLE_LINK), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const res = await handleContextMenuClick({
      info: {
        menuItemId: CONTEXT_MENU_IDS.shortenLink,
        linkUrl: "https://example.com/guide",
      },
      storage,
      effects,
      baseUrl: "https://sjrshort.com",
      fetchImpl: fetchMock,
    });

    expect(res.ok).toBe(true);
    expect(res.link?.short_url).toBe("https://sjrshort.com/abc1234");
    expect(effects.copied).toEqual(["https://sjrshort.com/abc1234"]);
    expect(effects.badges).toEqual([
      { text: "✓", color: "#10B981", ms: 2000 },
    ]);
    expect(effects.notifs.length).toBe(1);
  });

  it("handles 'Shorten selected text as URL' and rejects non-URL text", async () => {
    const storage = await seedStorage();
    const effects = createEffects();

    const bad = await handleContextMenuClick({
      info: {
        menuItemId: CONTEXT_MENU_IDS.shortenSelection,
        selectionText: "hello world not a link",
      },
      storage,
      effects,
      baseUrl: "https://sjrshort.com",
    });
    expect(bad.ok).toBe(false);
    expect(effects.badges[0]?.text).toBe("!");

    const reuseFetch = (async () =>
      new Response(
        JSON.stringify({ data: [SAMPLE_LINK], next_cursor: null }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      )) as unknown as typeof fetch;

    const good = await handleContextMenuClick({
      info: {
        menuItemId: CONTEXT_MENU_IDS.shortenSelection,
        selectionText: "Visit https://example.com/guide today",
      },
      storage,
      effects,
      baseUrl: "https://sjrshort.com",
      fetchImpl: reuseFetch,
    });
    expect(good.ok).toBe(true);
    expect(good.reusedExisting).toBe(true);
    expect(effects.copied).toContain("https://sjrshort.com/abc1234");
  });

  it("handles 'Shorten this page' when unauthenticated without making API calls", async () => {
    const storage = new ExtensionStorage(createInMemoryStorageAdapter());
    const effects = createEffects();
    const fetchMock = vi.fn();

    const res = await handleContextMenuClick({
      info: {
        menuItemId: CONTEXT_MENU_IDS.shortenPage,
        pageUrl: "https://example.com/guide",
      },
      tab: { url: "https://example.com/guide", title: "Guide" },
      storage,
      effects,
      baseUrl: "https://sjrshort.com",
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(res.ok).toBe(false);
    expect(res.errorCode).toBe("NOT_SIGNED_IN");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
