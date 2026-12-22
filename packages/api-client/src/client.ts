import crypto from "node:crypto";
import { redactSecrets, validateBaseUrl } from "./security.js";

export interface MeResponse {
  user: {
    id: string;
    email: string;
    name: string | null;
  };
  workspace: {
    id: string;
    slug: string;
    name: string;
    type: string;
    role: string;
    plan: string;
    default_domain_id: number | null;
  };
  scopes: string[];
  plan: string;
  auth_kind?: string;
  key_prefix?: string;
}

export interface PublicLink {
  id: number;
  code: string;
  domain?: string | null;
  short_url: string;
  long_url: string;
  title: string | null;
  status: string;
  tags: string[];
  created_at: string;
  expires_at: string | null;
  click_count: number;
}

export interface LinkListResponse {
  data: PublicLink[];
  next_cursor: string | null;
}

export interface TagItem {
  id: number;
  name: string;
  linkCount?: number;
  createdAt?: string;
}

export interface DomainItem {
  id: number;
  hostname: string;
  status?: string;
  isDefault?: boolean;
  rootRedirectUrl?: string | null;
  createdAt?: string;
}

export interface QrCodeStyle {
  fgColor?: string;
  bgColor?: string;
  transparentBg?: boolean;
  dotStyle?: string;
  cornerStyle?: string;
  ecLevel?: "L" | "M" | "Q" | "H";
  frameText?: string;
  size?: number;
  printSize?: number;
  printUnit?: "mm" | "in";
  printDpi?: 300 | 600;
}

export interface QrCodeRecord {
  id: number;
  qrId: string;
  workspaceId: string;
  linkId: number;
  name: string;
  placementLabel: string | null;
  style: QrCodeStyle | null;
  encodedUrl: string;
  scanCount: number;
  lastScanAt: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

export interface QrCodesListResponse {
  link: {
    id: number;
    code: string;
    shortUrl: string;
    title: string | null;
  };
  items: QrCodeRecord[];
}

export interface BulkCreateItemInput {
  url: string;
  alias?: string;
  title?: string;
  tags?: string[];
  domain?: string | null;
  expires_at?: string;
}

export interface BulkCreateResponse {
  data: Array<{ index: number; link: PublicLink }>;
  errors: Array<{
    index: number;
    url: string;
    code: string;
    message: string;
  }>;
  summary: {
    total: number;
    succeeded: number;
    failed: number;
  };
}

export interface DeleteLinkResponse {
  deleted: boolean;
  code: string;
}

export interface DryRunRequestPreview {
  dry_run: true;
  method: "POST" | "PATCH" | "DELETE";
  url: string;
  headers: Record<string, string>;
  body?: unknown;
}

export type SjrApiErrorKind =
  | "auth"
  | "forbidden"
  | "rate_limited"
  | "plan_limit"
  | "validation"
  | "unsafe_url"
  | "not_found"
  | "conflict"
  | "network"
  | "timeout"
  | "server"
  | "unknown";

export class SjrApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly kind: SjrApiErrorKind;
  readonly retryAfterSeconds?: number;

  constructor(params: {
    status: number;
    code: string;
    message: string;
    kind?: SjrApiErrorKind;
    retryAfterSeconds?: number;
  }) {
    super(params.message);
    this.name = "SjrApiError";
    this.status = params.status;
    this.code = params.code;
    this.kind = params.kind ?? inferErrorKind(params.status, params.code);
    this.retryAfterSeconds = params.retryAfterSeconds;
  }
}

export function isSjrApiError(err: unknown): err is SjrApiError {
  return err instanceof SjrApiError;
}

export function inferErrorKind(status: number, code: string): SjrApiErrorKind {
  const upper = code.toUpperCase();
  if (status === 401 || upper === "UNAUTHORIZED") return "auth";
  if (
    status === 402 ||
    upper === "UPGRADE_REQUIRED" ||
    upper === "PLAN_LIMIT_REACHED"
  ) {
    return "plan_limit";
  }
  if (status === 429 || upper === "RATE_LIMITED") return "rate_limited";
  if (upper === "UNSAFE_URL" || upper === "BLOCKED_DOMAIN") return "unsafe_url";
  if (status === 403 || upper === "INSUFFICIENT_SCOPE" || upper === "FORBIDDEN") {
    return "forbidden";
  }
  if (status === 404 || upper === "NOT_FOUND") return "not_found";
  if (status === 409 || upper === "CONFLICT") return "conflict";
  if (status === 400 || status === 422 || upper === "VALIDATION_ERROR") {
    return "validation";
  }
  if (upper === "TIMEOUT" || status === 504) return "timeout";
  if (upper === "NETWORK_ERROR") return "network";
  if (status >= 500) return "server";
  return "unknown";
}

export interface DebugLogEvent {
  type: "request" | "response" | "retry" | "error";
  method: string;
  url: string;
  status?: number;
  attempt?: number;
  backoffMs?: number;
  durationMs?: number;
  message?: string;
}

export interface SjrApiClient {
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly dryRun: boolean;

  getMe(): Promise<MeResponse>;
  listLinks(params: {
    query?: string;
    tag?: string;
    status?: string;
    limit?: number;
    cursor?: string;
  }): Promise<LinkListResponse>;
  getLink(codeOrId: string): Promise<PublicLink>;
  listTags(): Promise<TagItem[]>;
  listDomains(activeOnly?: boolean): Promise<{
    domains: DomainItem[];
    defaultDomainId: number | null;
  }>;
  getLinkStats(
    codeOrId: string,
    params: { range?: string; includeBots?: boolean },
  ): Promise<Record<string, unknown>>;
  getWorkspaceOverview(params: {
    range?: string;
  }): Promise<Record<string, unknown>>;
  listLinkQrCodes(
    codeOrId: string,
    params?: { includeArchived?: boolean; ensureDefault?: boolean },
  ): Promise<QrCodesListResponse>;
  createLink(
    body: {
      url: string;
      alias?: string;
      title?: string;
      tags?: string[];
      domain?: string | null;
      expires_at?: string;
    },
    idempotencyKey?: string,
  ): Promise<PublicLink | DryRunRequestPreview>;
  updateLink(
    codeOrId: string,
    body: {
      url?: string;
      title?: string | null;
      tags?: string[];
      status?: "active" | "disabled" | "archived";
    },
  ): Promise<PublicLink | DryRunRequestPreview>;
  bulkCreateLinks(
    items: BulkCreateItemInput[],
    idempotencyKey?: string,
  ): Promise<BulkCreateResponse | DryRunRequestPreview>;
  deleteLink(
    codeOrId: string,
  ): Promise<DeleteLinkResponse | DryRunRequestPreview>;
}

const MAX_RETRIES = 2;
const MAX_RETRY_AFTER_MS = 10_000;

function parseRetryAfterMs(headerVal: string | null): number | undefined {
  if (!headerVal) return undefined;
  const trimmed = headerVal.trim();
  const numeric = Number(trimmed);
  if (Number.isFinite(numeric) && numeric >= 0) {
    return Math.min(MAX_RETRY_AFTER_MS, Math.max(50, Math.round(numeric * 1000)));
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) {
    const delta = dateMs - Date.now();
    if (delta > 0) return Math.min(MAX_RETRY_AFTER_MS, delta);
  }
  return undefined;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function mapHttpErrorToUserMessage(params: {
  status: number;
  apiCode?: string;
  apiMessage?: string;
  retryAfterSeconds?: number;
  apiKey?: string;
}): { code: string; kind: SjrApiErrorKind; message: string } {
  const rawCode = (params.apiCode ?? "").toUpperCase();
  const safeDetail = params.apiMessage
    ? redactSecrets(params.apiMessage, params.apiKey)
    : "";

  if (params.status === 401) {
    return {
      code: rawCode || "UNAUTHORIZED",
      kind: "auth",
      message:
        "Authentication failed: SJR_API_KEY is invalid, expired, or revoked. Create a new key in SJr Short -> Dashboard -> Developers.",
    };
  }

  if (rawCode === "INSUFFICIENT_SCOPE") {
    return {
      code: "INSUFFICIENT_SCOPE",
      kind: "forbidden",
      message:
        safeDetail ||
        "This API key lacks the required scope for this operation. Create a key with the necessary scope in Dashboard -> Developers.",
    };
  }

  if (params.status === 402 || rawCode === "UPGRADE_REQUIRED") {
    return {
      code: "PLAN_LIMIT_REACHED",
      kind: "plan_limit",
      message:
        safeDetail ||
        "Workspace plan limit reached. Upgrade your workspace plan in SJr Short -> Billing to continue.",
    };
  }

  if (params.status === 403) {
    return {
      code: rawCode || "FORBIDDEN",
      kind: "forbidden",
      message:
        safeDetail ||
        "Access denied. Check your API key scopes and workspace permissions.",
    };
  }

  if (params.status === 404) {
    return {
      code: rawCode || "NOT_FOUND",
      kind: "not_found",
      message: safeDetail || "Requested resource was not found in this workspace.",
    };
  }

  if (params.status === 409) {
    return {
      code: rawCode || "CONFLICT",
      kind: "conflict",
      message: safeDetail || "Conflict: that custom alias is already in use.",
    };
  }

  if (rawCode === "UNSAFE_URL" || rawCode === "BLOCKED_DOMAIN") {
    return {
      code: rawCode,
      kind: "unsafe_url",
      message:
        safeDetail ||
        "The destination URL was blocked by SJr Short safety scanning or domain policy.",
    };
  }

  if (params.status === 400 || params.status === 422) {
    return {
      code: rawCode || "VALIDATION_ERROR",
      kind: "validation",
      message: safeDetail || "The request parameters were invalid.",
    };
  }

  if (params.status === 429) {
    const waitHint =
      params.retryAfterSeconds !== undefined
        ? ` Retry after ~${params.retryAfterSeconds}s.`
        : " Please wait a moment and try again.";
    return {
      code: "RATE_LIMITED",
      kind: "rate_limited",
      message: `SJr Short API rate limit exceeded.${waitHint}`,
    };
  }

  if (params.status >= 500) {
    return {
      code: rawCode || "SERVER_ERROR",
      kind: "server",
      message: `SJr Short API returned a temporary server error (HTTP ${params.status}). Please retry shortly.`,
    };
  }

  return {
    code: rawCode || `HTTP_${params.status}`,
    kind: "unknown",
    message: safeDetail || `Request failed with HTTP ${params.status}.`,
  };
}

export interface HttpSjrApiClientOptions {
  baseUrl: string;
  apiKey: string;
  /** Client identifier used for `User-Agent` and `X-SJR-Client` (e.g. `"cli"`, `"mcp"`, `"action"`). */
  clientName?: string;
  /** Semantic client version (e.g. `"0.1.0"`). */
  clientVersion?: string;
  /** Optional explicit User-Agent override. */
  userAgent?: string;
  /** Optional explicit X-SJR-Client override. */
  clientHeader?: string;
  timeoutMs?: number;
  dryRun?: boolean;
  fetchFn?: typeof fetch;
  sleepFn?: (ms: number) => Promise<void>;
  maxRetries?: number;
  /** Optional debug callback; messages and URLs are guaranteed redacted. */
  onDebug?: (event: DebugLogEvent) => void;
}

export class HttpSjrApiClient implements SjrApiClient {
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly dryRun: boolean;
  readonly userAgent: string;
  readonly clientHeader: string;
  private readonly timeoutMs: number;
  private readonly fetchFn: typeof fetch;
  private readonly sleepFn: (ms: number) => Promise<void>;
  private readonly maxRetries: number;
  private readonly onDebug?: (event: DebugLogEvent) => void;

  constructor(options: HttpSjrApiClientOptions) {
    this.baseUrl = validateBaseUrl(options.baseUrl);
    this.apiKey = options.apiKey;
    this.dryRun = Boolean(options.dryRun);
    const name = (options.clientName ?? "api-client").trim().toLowerCase();
    const version = (options.clientVersion ?? "0.1.0").trim();
    this.userAgent = options.userAgent ?? `sjrshort-${name}/${version}`;
    this.clientHeader = options.clientHeader ?? `${name}/${version}`;
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.fetchFn = options.fetchFn ?? fetch;
    this.sleepFn = options.sleepFn ?? defaultSleep;
    this.maxRetries = options.maxRetries ?? MAX_RETRIES;
    this.onDebug = options.onDebug;
  }

  private emitDebug(event: DebugLogEvent): void {
    if (!this.onDebug) return;
    this.onDebug({
      ...event,
      url: redactSecrets(event.url, this.apiKey),
      ...(event.message
        ? { message: redactSecrets(event.message, this.apiKey) }
        : {}),
    });
  }

  private buildPreview(
    method: "POST" | "PATCH" | "DELETE",
    path: string,
    body?: unknown,
    idempotencyKey?: string,
  ): DryRunRequestPreview {
    const headers: Record<string, string> = {
      Authorization: "Bearer [REDACTED]",
      Accept: "application/json",
      "User-Agent": this.userAgent,
      "X-SJR-Client": this.clientHeader,
    };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
    }
    if (idempotencyKey) {
      headers["Idempotency-Key"] = idempotencyKey;
    }
    return {
      dry_run: true,
      method,
      url: `${this.baseUrl}${path}`,
      headers,
      ...(body !== undefined ? { body } : {}),
    };
  }

  private async request<T>(params: {
    method: "GET" | "POST" | "PATCH" | "DELETE";
    path: string;
    query?: Record<string, string | number | boolean | undefined>;
    body?: unknown;
    idempotencyKey?: string;
  }): Promise<T> {
    const url = new URL(`${this.baseUrl}${params.path}`);
    if (params.query) {
      for (const [k, v] of Object.entries(params.query)) {
        if (v !== undefined && v !== "") {
          url.searchParams.set(k, String(v));
        }
      }
    }

    const canRetry = params.method === "GET" || Boolean(params.idempotencyKey);

    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.apiKey}`,
      Accept: "application/json",
      "User-Agent": this.userAgent,
      "X-SJR-Client": this.clientHeader,
    };
    if (params.body !== undefined) {
      headers["Content-Type"] = "application/json";
    }
    if (params.idempotencyKey) {
      headers["Idempotency-Key"] = params.idempotencyKey;
    }

    let attempt = 0;
    while (true) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      const startedAt = Date.now();
      this.emitDebug({
        type: "request",
        method: params.method,
        url: url.toString(),
        attempt: attempt + 1,
      });

      try {
        const res = await this.fetchFn(url.toString(), {
          method: params.method,
          headers,
          body:
            params.body !== undefined ? JSON.stringify(params.body) : undefined,
          signal: controller.signal,
          redirect: "error",
        });
        clearTimeout(timer);

        this.emitDebug({
          type: "response",
          method: params.method,
          url: url.toString(),
          status: res.status,
          attempt: attempt + 1,
          durationMs: Date.now() - startedAt,
        });

        if (res.ok) {
          const text = await res.text();
          if (!text) return {} as T;
          return JSON.parse(text) as T;
        }

        let apiCode: string | undefined;
        let apiMessage: string | undefined;
        try {
          const errJson = (await res.json()) as {
            error?: { code?: string; message?: string };
          };
          apiCode = errJson?.error?.code;
          apiMessage = errJson?.error?.message;
        } catch {
          // Non-JSON error body
        }

        const retryAfterHeader = res.headers.get("retry-after");
        const retryAfterMs = parseRetryAfterMs(retryAfterHeader);
        const retryAfterSeconds =
          retryAfterMs !== undefined ? Math.ceil(retryAfterMs / 1000) : undefined;

        const retryableStatus = res.status === 429 || res.status >= 500;
        if (canRetry && retryableStatus && attempt < this.maxRetries) {
          const backoffMs =
            retryAfterMs ?? Math.min(4_000, 250 * 2 ** attempt);
          attempt += 1;
          this.emitDebug({
            type: "retry",
            method: params.method,
            url: url.toString(),
            status: res.status,
            attempt,
            backoffMs,
          });
          await this.sleepFn(backoffMs);
          continue;
        }

        const mapped = mapHttpErrorToUserMessage({
          status: res.status,
          apiCode,
          apiMessage,
          retryAfterSeconds,
          apiKey: this.apiKey,
        });
        throw new SjrApiError({
          status: res.status,
          code: mapped.code,
          kind: mapped.kind,
          message: mapped.message,
          retryAfterSeconds,
        });
      } catch (err) {
        clearTimeout(timer);
        if (err instanceof SjrApiError) {
          throw err;
        }

        const isAbort =
          err instanceof Error &&
          (err.name === "AbortError" || err.name === "TimeoutError");

        if (canRetry && attempt < this.maxRetries) {
          const backoffMs = Math.min(4_000, 250 * 2 ** attempt);
          attempt += 1;
          this.emitDebug({
            type: "retry",
            method: params.method,
            url: url.toString(),
            attempt,
            backoffMs,
            message: err instanceof Error ? err.message : String(err),
          });
          await this.sleepFn(backoffMs);
          continue;
        }

        if (isAbort) {
          this.emitDebug({
            type: "error",
            method: params.method,
            url: url.toString(),
            message: `timeout after ${this.timeoutMs}ms`,
          });
          throw new SjrApiError({
            status: 504,
            code: "TIMEOUT",
            kind: "timeout",
            message: `Request to SJr Short timed out after ${this.timeoutMs}ms.`,
          });
        }

        const safeErr = redactSecrets(
          err instanceof Error ? err.message : String(err),
          this.apiKey,
        );
        this.emitDebug({
          type: "error",
          method: params.method,
          url: url.toString(),
          message: safeErr,
        });
        throw new SjrApiError({
          status: 503,
          code: "NETWORK_ERROR",
          kind: "network",
          message: `Could not reach SJr Short API: ${safeErr}`,
        });
      }
    }
  }

  async getMe(): Promise<MeResponse> {
    return this.request<MeResponse>({ method: "GET", path: "/api/v1/me" });
  }

  async listLinks(params: {
    query?: string;
    tag?: string;
    status?: string;
    limit?: number;
    cursor?: string;
  }): Promise<LinkListResponse> {
    return this.request<LinkListResponse>({
      method: "GET",
      path: "/api/v1/links",
      query: {
        query: params.query,
        tag: params.tag,
        status: params.status,
        limit: params.limit,
        cursor: params.cursor,
      },
    });
  }

  async getLink(codeOrId: string): Promise<PublicLink> {
    return this.request<PublicLink>({
      method: "GET",
      path: `/api/v1/links/${encodeURIComponent(codeOrId)}`,
    });
  }

  async listTags(): Promise<TagItem[]> {
    const res = await this.request<{ items?: TagItem[]; data?: TagItem[] }>({
      method: "GET",
      path: "/api/v1/tags",
    });
    return res.items ?? res.data ?? [];
  }

  async listDomains(activeOnly = false): Promise<{
    domains: DomainItem[];
    defaultDomainId: number | null;
  }> {
    const res = await this.request<{
      domains?: DomainItem[];
      items?: DomainItem[];
      defaultDomainId?: number | null;
    }>({
      method: "GET",
      path: "/api/v1/domains",
      query: activeOnly ? { activeOnly: "true" } : undefined,
    });
    return {
      domains: res.domains ?? res.items ?? [],
      defaultDomainId: res.defaultDomainId ?? null,
    };
  }

  async getLinkStats(
    codeOrId: string,
    params: { range?: string; includeBots?: boolean },
  ): Promise<Record<string, unknown>> {
    return this.request<Record<string, unknown>>({
      method: "GET",
      path: `/api/v1/links/${encodeURIComponent(codeOrId)}/stats`,
      query: {
        range: params.range ?? "7d",
        includeBots: params.includeBots ? "1" : "0",
      },
    });
  }

  async getWorkspaceOverview(params: {
    range?: string;
  }): Promise<Record<string, unknown>> {
    return this.request<Record<string, unknown>>({
      method: "GET",
      path: "/api/v1/stats/overview",
      query: { range: params.range ?? "7d" },
    });
  }

  async listLinkQrCodes(
    codeOrId: string,
    params?: { includeArchived?: boolean; ensureDefault?: boolean },
  ): Promise<QrCodesListResponse> {
    return this.request<QrCodesListResponse>({
      method: "GET",
      path: `/api/v1/links/${encodeURIComponent(codeOrId)}/qr-codes`,
      query: {
        includeArchived: params?.includeArchived ? "1" : undefined,
        ensureDefault: params?.ensureDefault ? "1" : undefined,
      },
    });
  }

  async createLink(
    body: {
      url: string;
      alias?: string;
      title?: string;
      tags?: string[];
      domain?: string | null;
      expires_at?: string;
    },
    idempotencyKey?: string,
  ): Promise<PublicLink | DryRunRequestPreview> {
    const key = idempotencyKey ?? crypto.randomUUID();
    if (this.dryRun) {
      return this.buildPreview("POST", "/api/v1/links", body, key);
    }
    return this.request<PublicLink>({
      method: "POST",
      path: "/api/v1/links",
      body,
      idempotencyKey: key,
    });
  }

  async updateLink(
    codeOrId: string,
    body: {
      url?: string;
      title?: string | null;
      tags?: string[];
      status?: "active" | "disabled" | "archived";
    },
  ): Promise<PublicLink | DryRunRequestPreview> {
    const path = `/api/v1/links/${encodeURIComponent(codeOrId)}`;
    if (this.dryRun) {
      return this.buildPreview("PATCH", path, body);
    }
    return this.request<PublicLink>({
      method: "PATCH",
      path,
      body,
    });
  }

  async bulkCreateLinks(
    items: BulkCreateItemInput[],
    idempotencyKey?: string,
  ): Promise<BulkCreateResponse | DryRunRequestPreview> {
    const key = idempotencyKey ?? crypto.randomUUID();
    const payload = { items };
    if (this.dryRun) {
      return this.buildPreview("POST", "/api/v1/links/bulk-create", payload, key);
    }
    return this.request<BulkCreateResponse>({
      method: "POST",
      path: "/api/v1/links/bulk-create",
      body: payload,
      idempotencyKey: key,
    });
  }

  async deleteLink(
    codeOrId: string,
  ): Promise<DeleteLinkResponse | DryRunRequestPreview> {
    const path = `/api/v1/links/${encodeURIComponent(codeOrId)}`;
    if (this.dryRun) {
      return this.buildPreview("DELETE", path);
    }
    return this.request<DeleteLinkResponse>({
      method: "DELETE",
      path,
    });
  }
}
