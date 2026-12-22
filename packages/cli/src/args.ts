import { CliUsageError, EXIT_CODES } from "./exit-codes.js";

export type CliCommand =
  | "create"
  | "get"
  | "list"
  | "stats"
  | "qr"
  | "whoami"
  | "auth"
  | "version"
  | "help";

export interface ParsedCliArgs {
  command: CliCommand;
  positionals: string[];
  flags: {
    alias?: string;
    title?: string;
    tags: string[];
    domain?: string;
    expires?: string;
    query?: string;
    status?: string;
    limit?: number;
    cursor?: string;
    range?: string;
    includeBots: boolean;
    output?: string;
    qrId?: string;
    size?: number;
    keyFile?: string;
    baseUrl?: string;
    json: boolean;
    plain: boolean;
    dryRun: boolean;
    idempotencyKey?: string;
    debug: boolean;
    stdin: boolean;
    timeoutMs?: number;
  };
}

const KNOWN_COMMANDS = new Set<string>([
  "create",
  "get",
  "list",
  "stats",
  "qr",
  "whoami",
  "auth",
  "version",
  "help",
  "login",
]);

const VALUE_FLAGS = new Set<string>([
  "--alias",
  "--title",
  "--tag",
  "--domain",
  "--expires",
  "--query",
  "--status",
  "--limit",
  "--cursor",
  "--range",
  "--output",
  "-o",
  "--qr-id",
  "--size",
  "--key-file",
  "--base-url",
  "--idempotency-key",
  "--timeout",
]);

export function parseCliArgs(argv: readonly string[]): ParsedCliArgs {
  const flags: ParsedCliArgs["flags"] = {
    tags: [],
    includeBots: false,
    json: false,
    plain: false,
    dryRun: false,
    debug: false,
    stdin: false,
  };

  const positionals: string[] = [];
  let afterDoubleDash = false;

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]!;

    if (afterDoubleDash) {
      positionals.push(token);
      continue;
    }

    if (token === "--") {
      afterDoubleDash = true;
      continue;
    }

    if (token === "-") {
      flags.stdin = true;
      continue;
    }

    if (token === "-h" || token === "--help") {
      return { command: "help", positionals: [], flags };
    }
    if (token === "-v" || token === "--version") {
      return { command: "version", positionals: [], flags };
    }

    if (token.startsWith("--") || (token.startsWith("-") && token.length === 2)) {
      const eqIdx = token.indexOf("=");
      const name = eqIdx >= 0 ? token.slice(0, eqIdx) : token;
      let inlineVal = eqIdx >= 0 ? token.slice(eqIdx + 1) : undefined;

      if (VALUE_FLAGS.has(name)) {
        if (inlineVal === undefined) {
          if (i + 1 >= argv.length) {
            throw new CliUsageError(`Missing value for flag ${name}.`);
          }
          i += 1;
          inlineVal = argv[i]!;
        }
        switch (name) {
          case "--alias":
            flags.alias = inlineVal;
            break;
          case "--title":
            flags.title = inlineVal;
            break;
          case "--tag":
            flags.tags.push(inlineVal);
            break;
          case "--domain":
            flags.domain = inlineVal;
            break;
          case "--expires":
            flags.expires = inlineVal;
            break;
          case "--query":
            flags.query = inlineVal;
            break;
          case "--status":
            flags.status = inlineVal;
            break;
          case "--limit": {
            const parsed = Number(inlineVal);
            if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100) {
              throw new CliUsageError("--limit must be an integer between 1 and 100.");
            }
            flags.limit = parsed;
            break;
          }
          case "--cursor":
            flags.cursor = inlineVal;
            break;
          case "--range":
            flags.range = inlineVal;
            break;
          case "--output":
          case "-o":
            flags.output = inlineVal;
            break;
          case "--qr-id":
            flags.qrId = inlineVal;
            break;
          case "--size": {
            const parsed = Number(inlineVal);
            if (!Number.isInteger(parsed) || parsed < 128 || parsed > 4096) {
              throw new CliUsageError("--size must be an integer between 128 and 4096.");
            }
            flags.size = parsed;
            break;
          }
          case "--key-file":
            flags.keyFile = inlineVal;
            break;
          case "--base-url":
            flags.baseUrl = inlineVal;
            break;
          case "--idempotency-key":
            flags.idempotencyKey = inlineVal;
            break;
          case "--timeout": {
            const parsed = Number(inlineVal);
            if (!Number.isFinite(parsed) || parsed < 500 || parsed > 120_000) {
              throw new CliUsageError("--timeout must be between 500 and 120000 ms.");
            }
            flags.timeoutMs = Math.trunc(parsed);
            break;
          }
        }
        continue;
      }

      switch (name) {
        case "--json":
          flags.json = true;
          break;
        case "--plain":
          flags.plain = true;
          break;
        case "--dry-run":
          flags.dryRun = true;
          break;
        case "--debug":
          flags.debug = true;
          break;
        case "--stdin":
          flags.stdin = true;
          break;
        case "--include-bots":
          flags.includeBots = true;
          break;
        default:
          throw new CliUsageError(`Unknown flag: ${name}. Run \`sjrshort --help\` for usage.`);
      }
      continue;
    }

    positionals.push(token);
  }

  if (flags.json && flags.plain) {
    throw new CliUsageError("Cannot combine --json and --plain.");
  }

  if (positionals.length === 0) {
    if (flags.stdin) {
      return { command: "create", positionals: [], flags };
    }
    return { command: "help", positionals: [], flags };
  }

  const first = positionals[0]!;
  if (first === "login") {
    throw new CliUsageError(
      "Interactive `sjrshort login` is not yet available (requires OAuth device flow). Set SJR_API_KEY in your environment, pass --key-file, or run `SJR_API_KEY=<key> sjrshort auth set`.",
      EXIT_CODES.USAGE_ERROR,
      "LOGIN_UNSUPPORTED",
    );
  }

  if (KNOWN_COMMANDS.has(first)) {
    return {
      command: first as CliCommand,
      positionals: positionals.slice(1),
      flags,
    };
  }

  // Default command: `sjrshort <url> [<url2> ...]`
  return {
    command: "create",
    positionals,
    flags,
  };
}
