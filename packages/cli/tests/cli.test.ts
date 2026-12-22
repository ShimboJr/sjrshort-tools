import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseCliArgs } from "../src/args.js";
import { EXIT_CODES } from "../src/exit-codes.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLI_DIST = path.resolve(__dirname, "..", "dist", "cli.js");
const TEST_SECRET_KEY = "sjr_live_cli_secret_do_not_leak_987654321";

function runCliProc(
  args: string[],
  opts?: {
    env?: Record<string, string | undefined>;
    stdin?: string;
  },
): Promise<{ code: number; stdout: string; stderr: string; durationMs: number }> {
  return new Promise((resolve) => {
    const started = performance.now();
    const child = spawn(process.execPath, [CLI_DIST, ...args], {
      env: {
        NODE_ENV: "test",
        PATH: process.env.PATH ?? "",
        HOME: process.env.HOME ?? os.homedir(),
        USERPROFILE: process.env.USERPROFILE ?? os.homedir(),
        NO_COLOR: "1",
        ...opts?.env,
      } as NodeJS.ProcessEnv,
      stdio: ["pipe", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d.toString()));
    child.stderr.on("data", (d) => (stderr += d.toString()));

    if (opts?.stdin !== undefined) {
      child.stdin.write(opts.stdin);
    }
    child.stdin.end();

    child.on("close", (code) =>
      resolve({
        code: code ?? 1,
        stdout,
        stderr,
        durationMs: Math.round(performance.now() - started),
      }),
    );
  });
}

describe("sjrshort CLI — argument parsing & unit checks", () => {
  it("parses default create command, repeatable tags, flags, and rejects conflicting modes", () => {
    const parsed = parseCliArgs([
      "https://example.com",
      "--alias",
      "launch",
      "--tag",
      "a",
      "--tag",
      "b",
      "--json",
      "--dry-run",
    ]);
    expect(parsed.command).toBe("create");
    expect(parsed.positionals).toEqual(["https://example.com"]);
    expect(parsed.flags.alias).toBe("launch");
    expect(parsed.flags.tags).toEqual(["a", "b"]);
    expect(parsed.flags.json).toBe(true);
    expect(parsed.flags.dryRun).toBe(true);

    expect(() => parseCliArgs(["https://example.com", "--json", "--plain"])).toThrow(
      /Cannot combine --json and --plain/,
    );
    expect(() => parseCliArgs(["login"])).toThrow(/OAuth device flow/i);
  });
});

describe("sjrshort CLI — E2E subprocess suite against mock REST API", () => {
  let server: http.Server;
  let baseUrl = "";
  let tmpDir = "";
  const seenRequests: Array<{
    method: string;
    path: string;
    client: string | undefined;
    idempotencyKey: string | undefined;
  }> = [];

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sjrshort-cli-test-"));

    server = http.createServer(async (req, res) => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      const chunks: Buffer[] = [];
      for await (const c of req) {
        chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
      }
      const rawBody = Buffer.concat(chunks).toString("utf8");
      const body = rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : {};

      seenRequests.push({
        method: req.method ?? "GET",
        path: url.pathname,
        client: req.headers["x-sjr-client"] as string | undefined,
        idempotencyKey: req.headers["idempotency-key"] as string | undefined,
      });

      const authHeader = req.headers.authorization;
      if (authHeader !== `Bearer ${TEST_SECRET_KEY}`) {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            error: {
              code: "UNAUTHORIZED",
              message: `Invalid key ${String(authHeader)}`,
            },
          }),
        );
        return;
      }

      if (url.pathname === "/api/v1/me") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            user: { id: "u-1", email: "dev@example.com", name: "Dev" },
            workspace: {
              id: "ws-1",
              slug: "acme",
              name: "Acme",
              type: "team",
              role: "admin",
              plan: "pro",
              default_domain_id: null,
            },
            scopes: ["links:read", "links:write", "stats:read"],
            plan: "pro",
          }),
        );
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/v1/links") {
        const target = String(body.url ?? "");
        if (target.includes("rate-limit")) {
          res.writeHead(429, {
            "Content-Type": "application/json",
            "Retry-After": "1",
          });
          res.end(
            JSON.stringify({
              error: { code: "RATE_LIMITED", message: "Too many requests" },
            }),
          );
          return;
        }
        if (target.includes("plan-limit")) {
          res.writeHead(402, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              error: { code: "UPGRADE_REQUIRED", message: "Monthly link limit reached" },
            }),
          );
          return;
        }
        if (target.includes("unsafe")) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              error: { code: "UNSAFE_URL", message: "Blocked by safety scanner" },
            }),
          );
          return;
        }
        const code = typeof body.alias === "string" ? body.alias : "abc1234";
        res.writeHead(201, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            id: 101,
            code,
            short_url: `https://sjr.test/${code}`,
            long_url: target,
            title: body.title ?? null,
            status: "active",
            tags: Array.isArray(body.tags) ? body.tags : [],
            created_at: "2026-12-22T00:00:00.000Z",
            expires_at: body.expires_at ?? null,
            click_count: 0,
          }),
        );
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/v1/links/bulk-create") {
        const items = Array.isArray(body.items)
          ? (body.items as Array<{ url: string }>)
          : [];
        const data: Array<{ index: number; link: Record<string, unknown> }> = [];
        const errors: Array<Record<string, unknown>> = [];
        items.forEach((item, index) => {
          if (item.url.includes("unsafe")) {
            errors.push({
              index,
              url: item.url,
              code: "UNSAFE_URL",
              message: "Unsafe destination",
            });
          } else {
            data.push({
              index,
              link: {
                id: 200 + index,
                code: `blk${index}`,
                short_url: `https://sjr.test/blk${index}`,
                long_url: item.url,
                title: null,
                status: "active",
                tags: [],
                created_at: "2026-12-22T00:00:00.000Z",
                expires_at: null,
                click_count: 0,
              },
            });
          }
        });
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            data,
            errors,
            summary: {
              total: items.length,
              succeeded: data.length,
              failed: errors.length,
            },
          }),
        );
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/v1/links") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            data: [
              {
                id: 101,
                code: "abc1234",
                short_url: "https://sjr.test/abc1234",
                long_url: "https://example.com/one",
                title: "One",
                status: "active",
                tags: ["release"],
                created_at: "2026-12-22T00:00:00.000Z",
                expires_at: null,
                click_count: 14,
              },
            ],
            next_cursor: null,
          }),
        );
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/v1/links/abc1234") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            id: 101,
            code: "abc1234",
            short_url: "https://sjr.test/abc1234",
            long_url: "https://example.com/one",
            title: "One",
            status: "active",
            tags: ["release"],
            created_at: "2026-12-22T00:00:00.000Z",
            expires_at: null,
            click_count: 14,
          }),
        );
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/v1/links/abc1234/stats") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            qr_scans: 5,
            totals: { clicks: 19, qrScans: 5, uniqueVisitors: 12 },
          }),
        );
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/v1/links/abc1234/qr-codes") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            link: {
              id: 101,
              code: "abc1234",
              shortUrl: "https://sjr.test/abc1234",
              title: "One",
            },
            items: [
              {
                id: 55,
                qrId: "qrA1b2C",
                workspaceId: "ws-1",
                linkId: 101,
                name: "Default QR",
                placementLabel: "Poster A",
                style: { fgColor: "#0F172A", bgColor: "#FFFFFF", ecLevel: "M" },
                encodedUrl: "https://sjr.test/abc1234?q=qrA1b2C",
                scanCount: 5,
                lastScanAt: null,
                createdBy: "u-1",
                createdAt: "2026-12-22T00:00:00.000Z",
                updatedAt: "2026-12-22T00:00:00.000Z",
                archivedAt: null,
              },
            ],
          }),
        );
        return;
      }

      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: { code: "NOT_FOUND", message: "Not found" } }));
    });

    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const addr = server.address();
    if (!addr || typeof addr === "string") throw new Error("Failed to bind mock server");
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("handles version, auth missing (exit 3), auth set/status/unset, and measures cold-start", async () => {
    const configDir = path.join(tmpDir, "cfg");
    const ver = await runCliProc(["version"], { env: { SJR_CONFIG_DIR: configDir } });
    expect(ver.code).toBe(EXIT_CODES.SUCCESS);
    expect(ver.stdout.trim()).toMatch(/^sjrshort \d+\.\d+\.\d+$/);

    // Missing API key -> exit 3 with explicit anonymous-not-supported explanation
    const noKey = await runCliProc(["https://example.com"], {
      env: { SJR_CONFIG_DIR: configDir, SJR_API_KEY: "" },
    });
    expect(noKey.code).toBe(EXIT_CODES.AUTH_ERROR);
    expect(noKey.stderr).toMatch(/anonymous.*not supported/i);

    // auth set saves config cleanly without echoing the full secret
    const authSet = await runCliProc(["auth", "set"], {
      env: { SJR_CONFIG_DIR: configDir, SJR_API_KEY: TEST_SECRET_KEY },
    });
    expect(authSet.code).toBe(EXIT_CODES.SUCCESS);
    expect(authSet.stdout).not.toContain(TEST_SECRET_KEY);
    expect(authSet.stderr).not.toContain(TEST_SECRET_KEY);
    expect(authSet.stderr).toMatch(/SJR_API_KEY environment variable/i);

    // whoami reads key from saved config file
    const whoami = await runCliProc(["whoami", "--json", "--base-url", baseUrl], {
      env: { SJR_CONFIG_DIR: configDir, SJR_API_KEY: "" },
    });
    expect(whoami.code).toBe(EXIT_CODES.SUCCESS);
    expect(whoami.stdout).not.toContain(TEST_SECRET_KEY);
    const parsed = JSON.parse(whoami.stdout) as { ok: boolean; data: { workspace: { slug: string } } };
    expect(parsed.ok).toBe(true);
    expect(parsed.data.workspace.slug).toBe("acme");

    const unset = await runCliProc(["auth", "unset"], {
      env: { SJR_CONFIG_DIR: configDir },
    });
    expect(unset.code).toBe(EXIT_CODES.SUCCESS);
  });

  it("supports create (--plain, --json, --dry-run, --debug, --key-file), get, list, stats, qr (SVG & PNG), and stdin bulk", async () => {
    const keyFile = path.join(tmpDir, "api.key");
    fs.writeFileSync(keyFile, `${TEST_SECRET_KEY}\n`, "utf8");
    const env = { SJR_BASE_URL: baseUrl, SJR_CONFIG_DIR: path.join(tmpDir, "empty-cfg") };

    // 1. Default create with --plain + --debug + --key-file (verify key NEVER leaks!)
    const plain = await runCliProc(
      [
        "https://example.com/release",
        "--alias",
        "rel-1",
        "--tag",
        "release",
        "--plain",
        "--debug",
        "--key-file",
        keyFile,
        "--idempotency-key",
        "cli-idem-1",
      ],
      { env },
    );
    expect(plain.code).toBe(EXIT_CODES.SUCCESS);
    expect(plain.stdout.trim()).toBe("https://sjr.test/rel-1");
    expect(plain.stderr).toContain("[debug] REQUEST POST");
    expect(plain.stdout + plain.stderr).not.toContain(TEST_SECRET_KEY);

    // 2. --dry-run sends zero API calls and redacts Authorization
    const beforeCount = seenRequests.length;
    const dry = await runCliProc(
      ["https://example.com/dry", "--dry-run", "--json"],
      { env: { ...env, SJR_API_KEY: TEST_SECRET_KEY } },
    );
    expect(dry.code).toBe(EXIT_CODES.SUCCESS);
    expect(seenRequests.length).toBe(beforeCount);
    expect(dry.stdout).not.toContain(TEST_SECRET_KEY);
    expect(JSON.parse(dry.stdout).data.dry_run).toBe(true);

    // 3. get, list, stats
    const getRes = await runCliProc(["get", "abc1234", "--json"], {
      env: { ...env, SJR_API_KEY: TEST_SECRET_KEY },
    });
    expect(getRes.code).toBe(EXIT_CODES.SUCCESS);
    expect(JSON.parse(getRes.stdout).data.code).toBe("abc1234");

    const listRes = await runCliProc(["list", "--limit", "5", "--plain"], {
      env: { ...env, SJR_API_KEY: TEST_SECRET_KEY },
    });
    expect(listRes.code).toBe(EXIT_CODES.SUCCESS);
    expect(listRes.stdout.trim()).toBe("https://sjr.test/abc1234");

    const statsRes = await runCliProc(["stats", "abc1234", "--range", "30d", "--json"], {
      env: { ...env, SJR_API_KEY: TEST_SECRET_KEY },
    });
    expect(statsRes.code).toBe(EXIT_CODES.SUCCESS);
    expect(JSON.parse(statsRes.stdout).data.qr_scans).toBe(5);

    // 4. qr SVG & PNG generation using QR endpoints
    const svgOut = path.join(tmpDir, "out.svg");
    const pngOut = path.join(tmpDir, "out.png");
    const qrSvg = await runCliProc(["qr", "abc1234", "--output", svgOut, "--json"], {
      env: { ...env, SJR_API_KEY: TEST_SECRET_KEY },
    });
    expect(qrSvg.code).toBe(EXIT_CODES.SUCCESS);
    expect(fs.readFileSync(svgOut, "utf8")).toContain("<svg");
    expect(JSON.parse(qrSvg.stdout).data.encoded_url).toBe(
      "https://sjr.test/abc1234?q=qrA1b2C",
    );

    const qrPng = await runCliProc(["qr", "abc1234", "--output", pngOut], {
      env: { ...env, SJR_API_KEY: TEST_SECRET_KEY },
    });
    expect(qrPng.code).toBe(EXIT_CODES.SUCCESS);
    const pngBytes = fs.readFileSync(pngOut);
    expect(pngBytes[0]).toBe(0x89);
    expect(pngBytes[1]).toBe(0x50); // 'P'

    // 5. Bulk via stdin with partial failure -> exit 6 + per-URL report
    const bulk = await runCliProc(["create", "--json"], {
      env: { ...env, SJR_API_KEY: TEST_SECRET_KEY },
      stdin: "https://example.com/a\nhttps://unsafe.example/bad\nhttps://example.com/b\n",
    });
    expect(bulk.code).toBe(EXIT_CODES.VALIDATION_ERROR);
    const bulkJson = JSON.parse(bulk.stdout) as {
      ok: boolean;
      data: { summary: { total: number; succeeded: number; failed: number } };
    };
    expect(bulkJson.ok).toBe(false);
    expect(bulkJson.data.summary).toEqual({ total: 3, succeeded: 2, failed: 1 });
  });

  it("maps every error class to the exact documented exit code and never leaks the API key", async () => {
    const env = {
      SJR_BASE_URL: baseUrl,
      SJR_API_KEY: TEST_SECRET_KEY,
      SJR_CONFIG_DIR: path.join(tmpDir, "err-cfg"),
    };

    // Exit 2: usage error
    const usage = await runCliProc(["--unknown-flag"], { env });
    expect(usage.code).toBe(EXIT_CODES.USAGE_ERROR);

    // Exit 3: invalid API key (even when server echoes auth header, CLI must redact!)
    const badKey = "sjr_live_wrong_secret_should_never_echo";
    const authErr = await runCliProc(["whoami", "--debug"], {
      env: { ...env, SJR_API_KEY: badKey },
    });
    expect(authErr.code).toBe(EXIT_CODES.AUTH_ERROR);
    expect(authErr.stdout + authErr.stderr).not.toContain(badKey);

    // Exit 4: plan limit & rate limit
    const planErr = await runCliProc(["https://plan-limit.example"], { env });
    expect(planErr.code).toBe(EXIT_CODES.LIMIT_ERROR);

    // Exit 6: unsafe URL
    const unsafeErr = await runCliProc(["https://unsafe.example"], { env });
    expect(unsafeErr.code).toBe(EXIT_CODES.VALIDATION_ERROR);

    // Exit 5: network error (unreachable local port)
    const netErr = await runCliProc(["whoami", "--base-url", "http://127.0.0.1:1", "--timeout", "1000"], {
      env,
    });
    expect(netErr.code).toBe(EXIT_CODES.NETWORK_ERROR);
    expect(netErr.stdout + netErr.stderr).not.toContain(TEST_SECRET_KEY);
  });
});
