import {
  BaseUrlValidationError,
  validateBaseUrl as validateApiBaseUrl,
} from "@sjrshort/api-client";

export interface McpConfig {
  apiKey: string;
  baseUrl: string;
  readOnly: boolean;
  enableDestructive: boolean;
  defaultDomain?: string;
  dryRun: boolean;
  timeoutMs: number;
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

const HOSTNAME_RE =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

function parseBooleanFlag(raw: string | undefined, defaultValue: boolean): boolean {
  if (raw === undefined || raw.trim() === "") return defaultValue;
  const normalized = raw.trim().toLowerCase();
  if (normalized === "true" || normalized === "1" || normalized === "yes") {
    return true;
  }
  if (normalized === "false" || normalized === "0" || normalized === "no") {
    return false;
  }
  return defaultValue;
}

export function validateBaseUrl(rawUrl: string): string {
  try {
    return validateApiBaseUrl(rawUrl);
  } catch (err) {
    if (err instanceof BaseUrlValidationError) {
      throw new ConfigError(err.message);
    }
    throw err;
  }
}

export function loadMcpConfig(
  env: Record<string, string | undefined> = process.env,
  argv: readonly string[] = process.argv.slice(2),
): McpConfig {
  const apiKey = env.SJR_API_KEY?.trim() ?? "";
  if (!apiKey) {
    throw new ConfigError(
      "SJR_API_KEY is required. Generate a scoped API key in SJr Short -> Dashboard -> Developers and pass it via the SJR_API_KEY environment variable.",
    );
  }

  const rawBaseUrl = env.SJR_BASE_URL?.trim() || "https://sjrshort.com";
  const baseUrl = validateBaseUrl(rawBaseUrl);

  const readOnly = parseBooleanFlag(env.SJR_MCP_READ_ONLY, false);
  const enableDestructive =
    !readOnly && parseBooleanFlag(env.SJR_MCP_ENABLE_DESTRUCTIVE, false);

  const rawDomain = env.SJR_MCP_DEFAULT_DOMAIN?.trim().toLowerCase();
  let defaultDomain: string | undefined;
  if (rawDomain) {
    if (!HOSTNAME_RE.test(rawDomain)) {
      throw new ConfigError(
        "SJR_MCP_DEFAULT_DOMAIN must be a valid hostname (e.g. go.example.com).",
      );
    }
    defaultDomain = rawDomain;
  }

  const cliDryRun = argv.includes("--dry-run");
  const dryRun = cliDryRun || parseBooleanFlag(env.SJR_MCP_DRY_RUN, false);

  const rawTimeout = Number(env.SJR_MCP_TIMEOUT_MS ?? "15000");
  const timeoutMs =
    Number.isFinite(rawTimeout) && rawTimeout >= 500 && rawTimeout <= 60_000
      ? Math.trunc(rawTimeout)
      : 15_000;

  return {
    apiKey,
    baseUrl,
    readOnly,
    enableDestructive,
    defaultDomain,
    dryRun,
    timeoutMs,
  };
}

