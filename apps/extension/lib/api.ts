import {
  validateShortenUrl,
  type CreateLinkRequest,
  type ExtensionDomainDto,
  type ExtensionMeResponse,
  type ExtensionTagDto,
  type Link,
  type LinkListResponse,
} from "@sjr-short/shared";
import { getApiBaseUrl } from "./config";

export type ExtensionApiErrorKind =
  | "unauthorized"
  | "upgrade_required"
  | "rate_limited"
  | "offline"
  | "validation"
  | "timeout"
  | "server";

export class ExtensionApiError extends Error {
  readonly kind: ExtensionApiErrorKind;
  readonly status: number;
  readonly code: string;
  readonly retryAfterSeconds?: number;
  readonly requiredPlan?: string;
  readonly feature?: string;

  constructor(params: {
    kind: ExtensionApiErrorKind;
    status: number;
    code: string;
    message: string;
    retryAfterSeconds?: number;
    requiredPlan?: string;
    feature?: string;
  }) {
    super(params.message);
    this.name = "ExtensionApiError";
    this.kind = params.kind;
    this.status = params.status;
    this.code = params.code;
    this.retryAfterSeconds = params.retryAfterSeconds;
    this.requiredPlan = params.requiredPlan;
    this.feature = params.feature;
  }
}

export interface ExtensionApiClientOptions {
  baseUrl?: string;
  apiKey: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  maxRetries?: number;
  /** Optional hook invoked immediately when the API responds 401. */
  onUnauthorized?: () => void | Promise<void>;
}

function createIdempotencyKey(): string {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi?.randomUUID) {
    return `ext_${cryptoApi.randomUUID()}`;
  }
  const bytes = new Uint8Array(16);
  cryptoApi.getRandomValues(bytes);
  return `ext_${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isOfflineNow(): boolean {
  return (
    typeof navigator !== "undefined" &&
    typeof navigator.onLine === "boolean" &&
    navigator.onLine === false
  );
}

/**
 * Single centralized HTTP client for every SJr Short extension API request.
 * Security & reliability invariants:
 * - Never sends browser cookies (`credentials: "omit"`)
 * - Never logs API keys or destination URLs
 * - Pre-validates destination URLs via `@sjr-short/shared` before sending
 * - Applies request timeout + exponential backoff retries on 5xx / network blips
 * - Automatically attaches a stable `Idempotency-Key` on `POST /api/v1/links`
 */
export class ExtensionApiClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly onUnauthorized?: () => void | Promise<void>;

  constructor(options: ExtensionApiClientOptions) {
    this.baseUrl = (options.baseUrl ?? getApiBaseUrl()).replace(/\/+$/, "");
    this.apiKey = options.apiKey;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.timeoutMs = options.timeoutMs ?? 10_000;
    this.maxRetries = options.maxRetries ?? 2;
    this.onUnauthorized = options.onUnauthorized;
  }

  private async request<T>(
    path: string,
    init: {
      method: "GET" | "POST" | "DELETE";
      body?: unknown;
      idempotencyKey?: string;
    },
  ): Promise<T> {
    if (isOfflineNow()) {
      throw new ExtensionApiError({
        kind: "offline",
        status: 0,
        code: "OFFLINE",
        message: "You appear to be offline. Check your connection and try again.",
      });
    }

    const url = `${this.baseUrl}${path}`;
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.apiKey}`,
      Accept: "application/json",
    };
    if (init.body !== undefined) {
      headers["Content-Type"] = "application/json";
    }
    if (init.idempotencyKey) {
      headers["Idempotency-Key"] = init.idempotencyKey;
    }

    let attempt = 0;
    while (true) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);

      try {
        const response = await this.fetchImpl(url, {
          method: init.method,
          headers,
          body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
          credentials: "omit",
          cache: "no-store",
          signal: controller.signal,
        });
        clearTimeout(timer);

        if (response.ok) {
          return (await response.json()) as T;
        }

        const payload = (await response.json().catch(() => ({}))) as {
          error?: {
            code?: string;
            message?: string;
            requiredPlan?: string;
            feature?: string;
          };
        };
        const errCode = payload.error?.code ?? `HTTP_${response.status}`;
        const errMessage =
          payload.error?.message ?? `Request failed (${response.status}).`;

        if (response.status === 401) {
          if (this.onUnauthorized) {
            await this.onUnauthorized();
          }
          throw new ExtensionApiError({
            kind: "unauthorized",
            status: 401,
            code: errCode,
            message: "Session expired — reconnect your SJr Short account.",
          });
        }

        if (response.status === 402 || errCode === "UPGRADE_REQUIRED") {
          throw new ExtensionApiError({
            kind: "upgrade_required",
            status: 402,
            code: "UPGRADE_REQUIRED",
            message: errMessage,
            requiredPlan: payload.error?.requiredPlan,
            feature: payload.error?.feature,
          });
        }

        if (response.status === 429) {
          const retryRaw = response.headers.get("Retry-After");
          const retryAfter = retryRaw ? Number.parseInt(retryRaw, 10) : 60;
          throw new ExtensionApiError({
            kind: "rate_limited",
            status: 429,
            code: "RATE_LIMITED",
            message: errMessage,
            retryAfterSeconds: Number.isFinite(retryAfter) ? retryAfter : 60,
          });
        }

        // Retry only on transient 5xx responses
        if (response.status >= 500 && attempt < this.maxRetries) {
          attempt += 1;
          await sleep(250 * 2 ** (attempt - 1));
          continue;
        }

        throw new ExtensionApiError({
          kind: response.status >= 500 ? "server" : "validation",
          status: response.status,
          code: errCode,
          message: errMessage,
        });
      } catch (err) {
        clearTimeout(timer);
        if (err instanceof ExtensionApiError) {
          throw err;
        }
        const isAbort =
          err instanceof Error &&
          (err.name === "AbortError" || err.message.includes("aborted"));
        if (attempt < this.maxRetries) {
          attempt += 1;
          await sleep(250 * 2 ** (attempt - 1));
          continue;
        }
        if (isAbort) {
          throw new ExtensionApiError({
            kind: "timeout",
            status: 0,
            code: "TIMEOUT",
            message: "The request timed out. Please try again.",
          });
        }
        throw new ExtensionApiError({
          kind: "offline",
          status: 0,
          code: "NETWORK_ERROR",
          message: "Could not reach SJr Short. Check your connection.",
        });
      }
    }
  }

  async getSessionMe(): Promise<ExtensionMeResponse> {
    return this.request<ExtensionMeResponse>("/api/v1/extension/me", {
      method: "GET",
    });
  }

  async getRecentLinks(limit = 10): Promise<Link[]> {
    const clamped = Math.min(25, Math.max(1, limit));
    const res = await this.request<LinkListResponse>(
      `/api/v1/links?limit=${clamped}&status=active`,
      { method: "GET" },
    );
    return Array.isArray(res.data) ? res.data : [];
  }

  async findExistingLinkByDestination(
    rawUrl: string,
    ownHosts?: string[],
  ): Promise<Link | null> {
    const check = validateShortenUrl(rawUrl, {
      apiBaseUrl: this.baseUrl,
      ownHosts,
    });
    if (!check.ok) return null;

    const params = new URLSearchParams({
      long_url: check.url,
      status: "active",
      limit: "1",
    });
    const res = await this.request<LinkListResponse>(
      `/api/v1/links?${params.toString()}`,
      { method: "GET" },
    );
    return res.data?.[0] ?? null;
  }

  async createShortLink(
    input: CreateLinkRequest & { ownHosts?: string[] },
  ): Promise<Link> {
    const check = validateShortenUrl(input.url, {
      apiBaseUrl: this.baseUrl,
      ownHosts: input.ownHosts,
    });
    if (!check.ok) {
      throw new ExtensionApiError({
        kind: "validation",
        status: 400,
        code: check.code,
        message: check.message,
      });
    }

    const payload: Record<string, unknown> = {
      url: check.url,
    };
    if (input.alias?.trim()) {
      payload.alias = input.alias.trim();
    }
    if (input.title?.trim()) {
      payload.title = input.title.trim().slice(0, 200);
    }
    if (input.domain) {
      payload.domain = input.domain;
    }
    if (input.tags && input.tags.length > 0) {
      payload.tags = input.tags;
    }

    return this.request<Link>("/api/v1/links", {
      method: "POST",
      body: payload,
      idempotencyKey: createIdempotencyKey(),
    });
  }

  async getTags(): Promise<ExtensionTagDto[]> {
    const res = await this.request<{ items?: ExtensionTagDto[] }>(
      "/api/v1/tags",
      { method: "GET" },
    );
    return Array.isArray(res.items) ? res.items : [];
  }

  async getActiveDomains(): Promise<{
    domains: ExtensionDomainDto[];
    defaultDomainId: number | null;
  }> {
    return this.request<{
      domains: ExtensionDomainDto[];
      defaultDomainId: number | null;
    }>("/api/v1/domains?activeOnly=true", { method: "GET" });
  }

  async revokeKey(keyId: number): Promise<void> {
    await this.request<{ revoked: boolean }>(`/api/v1/keys/${keyId}`, {
      method: "DELETE",
    });
  }
}

