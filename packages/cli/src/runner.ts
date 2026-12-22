import {
  BaseUrlValidationError,
  DEFAULT_BASE_URL,
  HttpSjrApiClient,
  isSjrApiError,
  redactSecrets,
  validateBaseUrl,
  type BulkCreateItemInput,
  type BulkCreateResponse,
  type DryRunRequestPreview,
  type PublicLink,
} from "@sjrshort/api-client";
import { parseCliArgs, type ParsedCliArgs } from "./args.js";
import {
  getConfigFilePath,
  maskApiKeyPrefix,
  readKeyFromFile,
  removeStoredConfig,
  resolveApiKey,
  writeStoredConfig,
} from "./auth-store.js";
import {
  CliUsageError,
  EXIT_CODES,
  resolveExitCode,
  type ExitCode,
} from "./exit-codes.js";
import {
  Formatter,
  shouldUseColor,
  writeJson,
  writeLine,
  type OutputStreams,
} from "./output.js";
import { renderQrToFile } from "./qr-render.js";
import {
  CLI_BULK_MAX_PER_CALL,
  CLI_CLIENT_NAME,
  CLI_NAME,
  CLI_VERSION,
} from "./version.js";

const HELP_TEXT = `sjrshort ${CLI_VERSION} — Official CLI for SJr Short

USAGE
  sjrshort <url> [<url2> ...] [flags]    Shorten one or more URLs (default)
  sjrshort create [<url> ...] [flags]    Create short links (supports stdin)
  sjrshort get <code> [flags]            Fetch link metadata by code or ID
  sjrshort list [flags]                  List workspace links
  sjrshort stats <code> [--range 7d]     Fetch link click & QR scan analytics
  sjrshort qr <code> --output file.svg   Generate an SVG or PNG QR code
  sjrshort whoami                        Verify API key & print workspace info
  sjrshort auth <set|status|unset>       Manage local config (~/.config/sjrshort)
  sjrshort version                       Print CLI version

AUTHENTICATION (no anonymous mode — Turnstile requires a browser)
  1. --key-file <path>
  2. SJR_API_KEY environment variable (recommended in CI)
  3. Local config via \`SJR_API_KEY=<key> sjrshort auth set\` (0600 permissions)

COMMON FLAGS
  --alias <slug>            Custom back-half (3-32 chars, single URL only)
  --title <text>            Optional link title
  --tag <name>              Attach tag (repeatable: --tag launch --tag social)
  --domain <host>           Custom branded domain hostname
  --expires <iso-date>      Optional ISO-8601 expiration timestamp
  --query <text>            Search filter (list)
  --status <status>         Filter by status: active|disabled|archived (list)
  --limit <1-100>           Max results per page (list)
  --cursor <token>          Pagination cursor (list)
  --range <window>          24h|7d|30d|90d|all (stats)
  --output, -o <file>       Output .svg or .png file (qr)
  --qr-id <id>              Specific placement QR ID (qr)
  --size <px>               QR image width in pixels, 128-4096 (qr)
  --base-url <url>          Override API base URL (default: ${DEFAULT_BASE_URL})
  --key-file <path>         Read API key from file
  --idempotency-key <key>   Explicit Idempotency-Key for create/bulk
  --json                    Stable machine-readable JSON output
  --plain                   Print only short URL(s), one per line
  --dry-run                 Preview write request without calling the API
  --debug                   Log redacted HTTP debug details to stderr
  --help, -h                Show help
  --version, -v             Print version

EXIT CODES
  0  Success
  1  General or server error
  2  Usage / argument / configuration error
  3  Authentication or permission error
  4  Rate limit or plan limit reached
  5  Network or timeout error
  6  Validation, unsafe URL, or alias conflict error
`;

export interface RunCliOptions {
  argv: readonly string[];
  env?: Record<string, string | undefined>;
  streams?: OutputStreams;
  stdinText?: string | null;
  isStdinTTY?: boolean;
  fetchFn?: typeof fetch;
  sleepFn?: (ms: number) => Promise<void>;
}

async function readProcessStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  }
  return Buffer.concat(chunks).toString("utf8");
}

function parseUrlsFromText(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));
}

function isDryRunPreview(value: unknown): value is DryRunRequestPreview {
  return (
    Boolean(value) &&
    typeof value === "object" &&
    (value as Record<string, unknown>).dry_run === true
  );
}

function requireAuth(
  parsed: ParsedCliArgs,
  env: Record<string, string | undefined>,
): { apiKey: string; baseUrl: string; source: "key-file" | "env" | "config" } {
  const resolved = resolveApiKey({ keyFile: parsed.flags.keyFile, env });
  if (!resolved) {
    throw new CliUsageError(
      "Authentication required: anonymous link creation is not supported by the CLI (it requires browser Turnstile verification). Set SJR_API_KEY in your environment, pass --key-file <path>, or run `SJR_API_KEY=<key> sjrshort auth set`.",
      EXIT_CODES.AUTH_ERROR,
      "AUTH_REQUIRED",
    );
  }

  const rawBaseUrl =
    parsed.flags.baseUrl?.trim() ||
    env.SJR_BASE_URL?.trim() ||
    resolved.baseUrl ||
    DEFAULT_BASE_URL;

  try {
    const baseUrl = validateBaseUrl(rawBaseUrl);
    return { apiKey: resolved.apiKey, baseUrl, source: resolved.source };
  } catch (err) {
    if (err instanceof BaseUrlValidationError) {
      throw new CliUsageError(err.message, EXIT_CODES.USAGE_ERROR, "INVALID_BASE_URL");
    }
    throw err;
  }
}

export async function runCli(options: RunCliOptions): Promise<ExitCode> {
  const env = options.env ?? process.env;
  const streams: OutputStreams = options.streams ?? {
    stdout: process.stdout,
    stderr: process.stderr,
  };
  const useColor = shouldUseColor(streams.stdout, env);
  const stderrColor = shouldUseColor(streams.stderr, env);

  let parsed: ParsedCliArgs;
  let activeApiKey: string | undefined;

  try {
    parsed = parseCliArgs(options.argv);
  } catch (err) {
    const code = resolveExitCode(err);
    const message = err instanceof Error ? err.message : String(err);
    const wantsJson = options.argv.includes("--json");
    if (wantsJson) {
      writeJson(streams.stdout, {
        ok: false,
        error: {
          code: err instanceof CliUsageError ? err.code : "USAGE_ERROR",
          message,
          exit_code: code,
        },
      });
    } else {
      const fmt = new Formatter({ useColor: stderrColor });
      writeLine(streams.stderr, `${fmt.red("Error:")} ${message}`);
    }
    return code;
  }

  const { command, positionals, flags } = parsed;

  const emitError = (err: unknown): ExitCode => {
    const exitCode = resolveExitCode(err);
    const rawMsg = err instanceof Error ? err.message : String(err);
    const safeMsg = redactSecrets(rawMsg, activeApiKey);
    const errCode = isSjrApiError(err)
      ? err.code
      : err instanceof CliUsageError
        ? err.code
        : "CLI_ERROR";

    if (flags.json) {
      writeJson(
        streams.stdout,
        {
          ok: false,
          command,
          error: {
            code: errCode,
            message: safeMsg,
            exit_code: exitCode,
            ...(isSjrApiError(err) ? { status: err.status, kind: err.kind } : {}),
          },
        },
        activeApiKey,
      );
    } else {
      const fmt = new Formatter({ useColor: stderrColor, apiKey: activeApiKey });
      writeLine(streams.stderr, `${fmt.red("Error")} [${errCode}]: ${safeMsg}`, activeApiKey);
    }
    return exitCode;
  };

  try {
    // 1. Offline commands (no auth needed)
    if (command === "help") {
      if (flags.json) {
        writeJson(streams.stdout, {
          ok: true,
          command: "help",
          data: { name: CLI_NAME, version: CLI_VERSION, usage: HELP_TEXT },
        });
      } else {
        streams.stdout.write(HELP_TEXT);
      }
      return EXIT_CODES.SUCCESS;
    }

    if (command === "version") {
      if (flags.json) {
        writeJson(streams.stdout, {
          ok: true,
          command: "version",
          data: { name: CLI_NAME, version: CLI_VERSION },
        });
      } else if (flags.plain) {
        writeLine(streams.stdout, CLI_VERSION);
      } else {
        writeLine(streams.stdout, `${CLI_NAME} ${CLI_VERSION}`);
      }
      return EXIT_CODES.SUCCESS;
    }

    if (command === "auth") {
      const sub = positionals[0] ?? "status";
      const fmt = new Formatter({ useColor });

      if (sub === "set") {
        let keyToSave = "";
        if (flags.keyFile) {
          keyToSave = readKeyFromFile(flags.keyFile);
        } else if (flags.stdin) {
          const stdinVal =
            options.stdinText !== undefined && options.stdinText !== null
              ? options.stdinText
              : await readProcessStdin();
          keyToSave = stdinVal.trim();
        } else if (env.SJR_API_KEY?.trim()) {
          keyToSave = env.SJR_API_KEY.trim();
        }

        if (!keyToSave) {
          throw new CliUsageError(
            "Provide an API key via SJR_API_KEY, --key-file <path>, or --stdin (interactive prompts are disabled for CI safety).",
            EXIT_CODES.USAGE_ERROR,
            "MISSING_KEY_INPUT",
          );
        }
        activeApiKey = keyToSave;

        const baseUrl = flags.baseUrl?.trim()
          ? validateBaseUrl(flags.baseUrl.trim())
          : undefined;
        const savedPath = writeStoredConfig(
          {
            apiKey: keyToSave,
            ...(baseUrl ? { baseUrl } : {}),
          },
          env,
        );

        const warning =
          "Saved API key with owner-only (0600) permissions. In CI/CD pipelines, prefer the SJR_API_KEY environment variable instead of a config file.";

        if (flags.json) {
          writeJson(
            streams.stdout,
            {
              ok: true,
              command: "auth",
              data: {
                action: "set",
                config_path: savedPath,
                key_prefix: maskApiKeyPrefix(keyToSave),
                warning,
              },
            },
            activeApiKey,
          );
        } else {
          writeLine(
            streams.stdout,
            `${fmt.green("Saved")} API key (${maskApiKeyPrefix(keyToSave)}) to ${savedPath}`,
            activeApiKey,
          );
          writeLine(streams.stderr, `${fmt.yellow("Note:")} ${warning}`, activeApiKey);
        }
        return EXIT_CODES.SUCCESS;
      }

      if (sub === "unset") {
        const removed = removeStoredConfig(env);
        const configPath = getConfigFilePath(env);
        if (flags.json) {
          writeJson(streams.stdout, {
            ok: true,
            command: "auth",
            data: { action: "unset", removed, config_path: configPath },
          });
        } else {
          writeLine(
            streams.stdout,
            removed
              ? `Removed local config at ${configPath}`
              : `No local config found at ${configPath}`,
          );
        }
        return EXIT_CODES.SUCCESS;
      }

      if (sub === "status") {
        const resolved = resolveApiKey({ keyFile: flags.keyFile, env });
        activeApiKey = resolved?.apiKey;
        const configPath = getConfigFilePath(env);
        if (flags.json) {
          writeJson(
            streams.stdout,
            {
              ok: true,
              command: "auth",
              data: {
                configured: Boolean(resolved),
                source: resolved?.source ?? null,
                key_prefix: resolved ? maskApiKeyPrefix(resolved.apiKey) : null,
                config_path: configPath,
              },
            },
            activeApiKey,
          );
        } else if (resolved) {
          writeLine(
            streams.stdout,
            `Authenticated via ${resolved.source} (${maskApiKeyPrefix(resolved.apiKey)})`,
            activeApiKey,
          );
        } else {
          writeLine(
            streams.stdout,
            `Not configured. Set SJR_API_KEY or run \`SJR_API_KEY=<key> sjrshort auth set\`.`,
          );
        }
        return EXIT_CODES.SUCCESS;
      }

      throw new CliUsageError(
        `Unknown auth subcommand "${sub}". Use: auth set | auth status | auth unset.`,
      );
    }

    // 2. Authenticated commands
    const auth = requireAuth(parsed, env);
    activeApiKey = auth.apiKey;
    const fmt = new Formatter({ useColor, apiKey: activeApiKey });

    const client = new HttpSjrApiClient({
      baseUrl: auth.baseUrl,
      apiKey: auth.apiKey,
      clientName: CLI_CLIENT_NAME,
      clientVersion: CLI_VERSION,
      dryRun: flags.dryRun,
      timeoutMs: flags.timeoutMs,
      fetchFn: options.fetchFn,
      sleepFn: options.sleepFn,
      onDebug: flags.debug
        ? (ev) => {
            writeLine(
              streams.stderr,
              `[debug] ${ev.type.toUpperCase()} ${ev.method} ${ev.url}${
                ev.status !== undefined ? ` status=${ev.status}` : ""
              }${ev.durationMs !== undefined ? ` (${ev.durationMs}ms)` : ""}${
                ev.backoffMs !== undefined ? ` retry_in=${ev.backoffMs}ms` : ""
              }${ev.message ? ` ${ev.message}` : ""}`,
              activeApiKey,
            );
          }
        : undefined,
    });

    if (command === "whoami") {
      const me = await client.getMe();
      if (flags.json) {
        writeJson(streams.stdout, { ok: true, command, data: me }, activeApiKey);
      } else if (flags.plain) {
        writeLine(streams.stdout, me.workspace.slug, activeApiKey);
      } else {
        writeLine(
          streams.stdout,
          `${fmt.bold(me.workspace.name)} (${me.workspace.slug}) · plan=${me.plan} · role=${me.workspace.role}`,
          activeApiKey,
        );
        writeLine(
          streams.stdout,
          `User: ${me.user.email} · Scopes: ${me.scopes.join(", ") || "none"}`,
          activeApiKey,
        );
      }
      return EXIT_CODES.SUCCESS;
    }

    if (command === "get") {
      const code = positionals[0]?.trim();
      if (!code) {
        throw new CliUsageError("Usage: sjrshort get <code>");
      }
      const link = await client.getLink(code);
      if (flags.json) {
        writeJson(streams.stdout, { ok: true, command, data: link }, activeApiKey);
      } else if (flags.plain) {
        writeLine(streams.stdout, link.short_url, activeApiKey);
      } else {
        writeLine(streams.stdout, `${fmt.bold(link.short_url)} -> ${link.long_url}`, activeApiKey);
        writeLine(
          streams.stdout,
          `Status: ${link.status} · Clicks: ${link.click_count}${
            link.title ? ` · Title: ${link.title}` : ""
          }${link.tags.length ? ` · Tags: ${link.tags.join(", ")}` : ""}`,
          activeApiKey,
        );
      }
      return EXIT_CODES.SUCCESS;
    }

    if (command === "list") {
      const res = await client.listLinks({
        query: flags.query,
        tag: flags.tags[0],
        status: flags.status,
        limit: flags.limit ?? 20,
        cursor: flags.cursor,
      });
      if (flags.json) {
        writeJson(streams.stdout, { ok: true, command, data: res }, activeApiKey);
      } else if (flags.plain) {
        for (const item of res.data) {
          writeLine(streams.stdout, item.short_url, activeApiKey);
        }
      } else if (res.data.length === 0) {
        writeLine(streams.stdout, "No links found.", activeApiKey);
      } else {
        for (const item of res.data) {
          writeLine(
            streams.stdout,
            `${fmt.cyan(item.short_url)}  ${item.long_url}  ${fmt.dim(`(${item.click_count} clicks, ${item.status})`)}`,
            activeApiKey,
          );
        }
        if (res.next_cursor) {
          writeLine(
            streams.stdout,
            fmt.dim(`Next cursor: --cursor ${res.next_cursor}`),
            activeApiKey,
          );
        }
      }
      return EXIT_CODES.SUCCESS;
    }

    if (command === "stats") {
      const code = positionals[0]?.trim();
      if (!code) {
        throw new CliUsageError("Usage: sjrshort stats <code> [--range 7d]");
      }
      const stats = await client.getLinkStats(code, {
        range: flags.range ?? "7d",
        includeBots: flags.includeBots,
      });
      if (flags.json) {
        writeJson(streams.stdout, { ok: true, command, data: stats }, activeApiKey);
      } else {
        const totals = (stats.totals ?? stats.summary ?? stats) as Record<string, unknown>;
        const clicks = Number(totals.clicks ?? totals.totalClicks ?? 0) || 0;
        const qrScans = Number(stats.qr_scans ?? totals.qrScans ?? 0) || 0;
        const unique =
          Number(totals.uniqueVisitors ?? totals.unique_visitors ?? 0) || 0;
        if (flags.plain) {
          writeLine(streams.stdout, `${clicks}`, activeApiKey);
        } else {
          writeLine(
            streams.stdout,
            `${fmt.bold(code)} (${flags.range ?? "7d"}): ${clicks} clicks · ${qrScans} QR scans · ${unique} unique visitors`,
            activeApiKey,
          );
        }
      }
      return EXIT_CODES.SUCCESS;
    }

    if (command === "qr") {
      const code = positionals[0]?.trim();
      if (!code) {
        throw new CliUsageError("Usage: sjrshort qr <code> --output file.svg|png");
      }
      if (!flags.output) {
        throw new CliUsageError(
          "Missing required --output <file.svg|png> flag. Example: sjrshort qr launch --output launch.svg",
        );
      }

      const qrList = await client.listLinkQrCodes(code, { ensureDefault: true });
      const selected = flags.qrId
        ? qrList.items.find((q) => q.qrId === flags.qrId)
        : (qrList.items.find((q) => !q.archivedAt) ?? qrList.items[0]);

      if (!selected) {
        throw new CliUsageError(
          flags.qrId
            ? `QR code "${flags.qrId}" was not found for link "${code}".`
            : `No QR code available for link "${code}".`,
          EXIT_CODES.GENERAL_ERROR,
          "QR_NOT_FOUND",
        );
      }

      if (flags.dryRun) {
        const preview = {
          dry_run: true,
          code: qrList.link.code,
          qr_id: selected.qrId,
          encoded_url: selected.encodedUrl,
          output: flags.output,
        };
        if (flags.json) {
          writeJson(streams.stdout, { ok: true, command, data: preview }, activeApiKey);
        } else {
          writeLine(
            streams.stdout,
            `[dry-run] Would write QR (${selected.encodedUrl}) to ${flags.output}`,
            activeApiKey,
          );
        }
        return EXIT_CODES.SUCCESS;
      }

      const rendered = await renderQrToFile({
        encodedUrl: selected.encodedUrl,
        outputPath: flags.output,
        style: selected.style,
        size: flags.size,
      });

      const resultData = {
        code: qrList.link.code,
        qr_id: selected.qrId,
        name: selected.name,
        placement_label: selected.placementLabel,
        encoded_url: selected.encodedUrl,
        format: rendered.format,
        output_path: rendered.outputPath,
        bytes: rendered.bytes,
      };

      if (flags.json) {
        writeJson(streams.stdout, { ok: true, command, data: resultData }, activeApiKey);
      } else if (flags.plain) {
        writeLine(streams.stdout, rendered.outputPath, activeApiKey);
      } else {
        writeLine(
          streams.stdout,
          `${fmt.green("Wrote")} ${rendered.format.toUpperCase()} QR (${rendered.bytes} bytes) -> ${rendered.outputPath}`,
          activeApiKey,
        );
        writeLine(streams.stdout, fmt.dim(`Encoded URL: ${selected.encodedUrl}`), activeApiKey);
      }
      return EXIT_CODES.SUCCESS;
    }

    if (command === "create") {
      const urls: string[] = [...positionals];
      const stdinPiped =
        flags.stdin ||
        (options.stdinText !== undefined && options.stdinText !== null) ||
        (urls.length === 0 && !(options.isStdinTTY ?? Boolean(process.stdin.isTTY)));

      if (stdinPiped) {
        const rawStdin =
          options.stdinText !== undefined && options.stdinText !== null
            ? options.stdinText
            : await readProcessStdin();
        urls.push(...parseUrlsFromText(rawStdin));
      }

      if (urls.length === 0) {
        throw new CliUsageError(
          "Provide at least one URL as an argument or via stdin. Example: sjrshort https://example.com",
        );
      }

      if (urls.length > 1 && flags.alias) {
        throw new CliUsageError(
          "--alias can only be used when shortening a single URL.",
        );
      }

      if (urls.length > CLI_BULK_MAX_PER_CALL) {
        throw new CliUsageError(
          `Too many URLs (${urls.length}). Maximum ${CLI_BULK_MAX_PER_CALL} URLs per bulk request.`,
        );
      }

      // Single URL create
      if (urls.length === 1) {
        const result = await client.createLink(
          {
            url: urls[0]!,
            ...(flags.alias ? { alias: flags.alias } : {}),
            ...(flags.title ? { title: flags.title } : {}),
            ...(flags.tags.length > 0 ? { tags: flags.tags } : {}),
            ...(flags.domain ? { domain: flags.domain } : {}),
            ...(flags.expires ? { expires_at: flags.expires } : {}),
          },
          flags.idempotencyKey,
        );

        if (isDryRunPreview(result)) {
          if (flags.json) {
            writeJson(streams.stdout, { ok: true, command, data: result }, activeApiKey);
          } else {
            writeLine(
              streams.stdout,
              `[dry-run] ${result.method} ${result.url}`,
              activeApiKey,
            );
            writeJson(streams.stdout, result, activeApiKey);
          }
          return EXIT_CODES.SUCCESS;
        }

        const link = result as PublicLink;
        if (flags.json) {
          writeJson(streams.stdout, { ok: true, command, data: link }, activeApiKey);
        } else if (flags.plain) {
          writeLine(streams.stdout, link.short_url, activeApiKey);
        } else {
          writeLine(streams.stdout, fmt.bold(link.short_url), activeApiKey);
          writeLine(streams.stdout, fmt.dim(`-> ${link.long_url}`), activeApiKey);
        }
        return EXIT_CODES.SUCCESS;
      }

      // Bulk create (multiple URLs via args and/or stdin)
      const items: BulkCreateItemInput[] = urls.map((url) => ({
        url,
        ...(flags.title ? { title: flags.title } : {}),
        ...(flags.tags.length > 0 ? { tags: flags.tags } : {}),
        ...(flags.domain ? { domain: flags.domain } : {}),
        ...(flags.expires ? { expires_at: flags.expires } : {}),
      }));

      const res = await client.bulkCreateLinks(items, flags.idempotencyKey);
      if (isDryRunPreview(res)) {
        if (flags.json) {
          writeJson(streams.stdout, { ok: true, command, data: res }, activeApiKey);
        } else {
          writeLine(
            streams.stdout,
            `[dry-run] ${res.method} ${res.url} (${items.length} URLs)`,
            activeApiKey,
          );
          writeJson(streams.stdout, res, activeApiKey);
        }
        return EXIT_CODES.SUCCESS;
      }

      const bulk = res as BulkCreateResponse;
      if (flags.json) {
        writeJson(
          streams.stdout,
          {
            ok: bulk.summary.failed === 0,
            command,
            data: bulk,
          },
          activeApiKey,
        );
      } else if (flags.plain) {
        for (const created of bulk.data) {
          writeLine(streams.stdout, created.link.short_url, activeApiKey);
        }
        for (const err of bulk.errors) {
          writeLine(
            streams.stderr,
            `FAIL [${err.index}] ${err.url}: ${err.message}`,
            activeApiKey,
          );
        }
      } else {
        for (const created of bulk.data) {
          writeLine(
            streams.stdout,
            `${fmt.green("OK")}   ${fmt.bold(created.link.short_url)}  <- ${created.link.long_url}`,
            activeApiKey,
          );
        }
        for (const err of bulk.errors) {
          writeLine(
            streams.stderr,
            `${fmt.red("FAIL")} ${err.url} [${err.code}]: ${err.message}`,
            activeApiKey,
          );
        }
        writeLine(
          streams.stdout,
          fmt.dim(
            `Bulk summary: ${bulk.summary.succeeded}/${bulk.summary.total} succeeded, ${bulk.summary.failed} failed.`,
          ),
          activeApiKey,
        );
      }

      return bulk.summary.failed > 0
        ? EXIT_CODES.VALIDATION_ERROR
        : EXIT_CODES.SUCCESS;
    }

    throw new CliUsageError(`Unhandled command: ${command}`);
  } catch (err) {
    return emitError(err);
  }
}
