import { describe, expect, it, vi } from "vitest";
import {
  BaseUrlValidationError,
  HttpSjrApiClient,
  redactSecrets,
  SjrApiError,
  validateBaseUrl,
  type DebugLogEvent,
} from "../src/index.js";

describe("@sjrshort/api-client", () => {
  it("validates HTTPS base URLs, permits http://localhost, and rejects insecure or credentialed URLs", () => {
    expect(validateBaseUrl("https://sjrshort.com/")).toBe("https://sjrshort.com");
    expect(validateBaseUrl("http://localhost:3000/")).toBe("http://localhost:3000");
    expect(validateBaseUrl("http://127.0.0.1:8787")).toBe("http://127.0.0.1:8787");
    expect(() => validateBaseUrl("http://sjrshort.com")).toThrow(
      BaseUrlValidationError,
    );
    expect(() => validateBaseUrl("https://user:pass@sjrshort.com")).toThrow(
      BaseUrlValidationError,
    );
    expect(() => validateBaseUrl("not-a-url")).toThrow(BaseUrlValidationError);
  });

  it("sends User-Agent, X-SJR-Client, Authorization, and Idempotency-Key headers", async () => {
    const calls: Array<{ url: string; headers: Headers; method?: string }> = [];
    const fetchFn = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({
        url: String(input),
        headers: new Headers(init?.headers),
        method: init?.method,
      });
      return new Response(
        JSON.stringify({
          id: 1,
          code: "abc1234",
          short_url: "https://sjrshort.com/abc1234",
          long_url: "https://example.com",
          title: null,
          status: "active",
          tags: [],
          created_at: "2026-12-22T00:00:00.000Z",
          expires_at: null,
          click_count: 0,
        }),
        { status: 201 },
      );
    }) as unknown as typeof fetch;

    const client = new HttpSjrApiClient({
      baseUrl: "https://sjrshort.com",
      apiKey: "sjr_live_secretkey123456",
      clientName: "cli",
      clientVersion: "1.2.3",
      fetchFn,
    });

    await client.createLink({ url: "https://example.com" }, "idem-123");
    expect(calls).toHaveLength(1);
    expect(calls[0]!.headers.get("user-agent")).toBe("sjrshort-cli/1.2.3");
    expect(calls[0]!.headers.get("x-sjr-client")).toBe("cli/1.2.3");
    expect(calls[0]!.headers.get("authorization")).toBe(
      "Bearer sjr_live_secretkey123456",
    );
    expect(calls[0]!.headers.get("idempotency-key")).toBe("idem-123");
  });

  it("retries safe requests on 429 honouring Retry-After and never retries non-idempotent PATCH/DELETE", async () => {
    const sleepCalls: number[] = [];
    let getAttempts = 0;
    const fetchFn = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      if (init?.method === "GET") {
        getAttempts += 1;
        if (getAttempts === 1) {
          return new Response(
            JSON.stringify({ error: { code: "RATE_LIMITED", message: "Slow down" } }),
            { status: 429, headers: { "Retry-After": "2" } },
          );
        }
        return new Response(JSON.stringify({ data: [], next_cursor: null }), {
          status: 200,
        });
      }
      return new Response(
        JSON.stringify({ error: { code: "SERVER_ERROR", message: "boom" } }),
        { status: 500 },
      );
    }) as unknown as typeof fetch;

    const client = new HttpSjrApiClient({
      baseUrl: "https://sjrshort.com",
      apiKey: "sjr_live_secretkey123456",
      clientName: "cli",
      clientVersion: "0.1.0",
      fetchFn,
      sleepFn: async (ms) => {
        sleepCalls.push(ms);
      },
    });

    const list = await client.listLinks({ limit: 5 });
    expect(list.data).toEqual([]);
    expect(getAttempts).toBe(2);
    expect(sleepCalls).toEqual([2000]);

    // PATCH without idempotency key must NOT be retried
    let patchError: unknown;
    try {
      await client.updateLink("abc1234", { title: "New" });
    } catch (err) {
      patchError = err;
    }
    expect(patchError).toBeInstanceOf(SjrApiError);
    expect((patchError as SjrApiError).kind).toBe("server");
    expect(fetchFn).toHaveBeenCalledTimes(3); // 2 GET + 1 PATCH (no retry!)
  });

  it("classifies typed errors and redacts the API key in errors, dry-run previews, and debug logs", async () => {
    const secret = "sjr_live_supersecret999999";
    const debugEvents: DebugLogEvent[] = [];

    const fetchFn = vi.fn(async () => {
      throw new Error(`socket failed with Authorization: Bearer ${secret} and ${secret}`);
    }) as unknown as typeof fetch;

    const client = new HttpSjrApiClient({
      baseUrl: "https://sjrshort.com",
      apiKey: secret,
      clientName: "cli",
      clientVersion: "0.1.0",
      fetchFn,
      maxRetries: 0,
      onDebug: (ev) => debugEvents.push(ev),
    });

    let thrown: unknown;
    try {
      await client.getMe();
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(SjrApiError);
    expect((thrown as SjrApiError).kind).toBe("network");
    expect((thrown as SjrApiError).message).not.toContain(secret);
    expect(JSON.stringify(debugEvents)).not.toContain(secret);
    expect(redactSecrets(`Bearer ${secret}`, secret)).not.toContain(secret);

    const dryClient = new HttpSjrApiClient({
      baseUrl: "https://sjrshort.com",
      apiKey: secret,
      clientName: "action",
      clientVersion: "0.1.0",
      dryRun: true,
    });
    const preview = await dryClient.createLink({ url: "https://example.com" });
    expect(JSON.stringify(preview)).not.toContain(secret);
  });
});
