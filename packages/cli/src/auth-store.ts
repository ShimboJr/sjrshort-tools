import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export interface StoredCliConfig {
  apiKey?: string;
  baseUrl?: string;
}

export function getConfigDir(
  env: Record<string, string | undefined> = process.env,
  platform: NodeJS.Platform = process.platform,
): string {
  const override = env.SJR_CONFIG_DIR?.trim();
  if (override) return path.resolve(override);

  if (platform === "win32") {
    const appData = env.APPDATA?.trim() || path.join(os.homedir(), "AppData", "Roaming");
    return path.join(appData, "sjrshort");
  }
  if (platform === "darwin") {
    return path.join(os.homedir(), "Library", "Application Support", "sjrshort");
  }
  const xdg = env.XDG_CONFIG_HOME?.trim() || path.join(os.homedir(), ".config");
  return path.join(xdg, "sjrshort");
}

export function getConfigFilePath(
  env: Record<string, string | undefined> = process.env,
  platform: NodeJS.Platform = process.platform,
): string {
  return path.join(getConfigDir(env, platform), "config.json");
}

export function readStoredConfig(
  env: Record<string, string | undefined> = process.env,
): StoredCliConfig {
  const filePath = getConfigFilePath(env);
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const obj = parsed as Record<string, unknown>;
    return {
      apiKey: typeof obj.apiKey === "string" ? obj.apiKey.trim() : undefined,
      baseUrl: typeof obj.baseUrl === "string" ? obj.baseUrl.trim() : undefined,
    };
  } catch {
    return {};
  }
}

/**
 * Writes the CLI config file with owner-only permissions (`0o600` file, `0o700` dir).
 * Only called explicitly when the user runs `sjrshort auth set`.
 */
export function writeStoredConfig(
  config: StoredCliConfig,
  env: Record<string, string | undefined> = process.env,
): string {
  const dir = getConfigDir(env);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  try {
    fs.chmodSync(dir, 0o700);
  } catch {
    // chmod is best-effort on Windows
  }

  const filePath = path.join(dir, "config.json");
  const serialized = `${JSON.stringify(config, null, 2)}\n`;
  fs.writeFileSync(filePath, serialized, { encoding: "utf8", mode: 0o600 });
  try {
    fs.chmodSync(filePath, 0o600);
  } catch {
    // chmod is best-effort on Windows
  }
  return filePath;
}

export function removeStoredConfig(
  env: Record<string, string | undefined> = process.env,
): boolean {
  const filePath = getConfigFilePath(env);
  try {
    fs.unlinkSync(filePath);
    return true;
  } catch {
    return false;
  }
}

export function readKeyFromFile(keyFilePath: string): string {
  const raw = fs.readFileSync(path.resolve(keyFilePath), "utf8");
  const firstNonEmpty = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0 && !line.startsWith("#"));
  return firstNonEmpty ?? "";
}

export function maskApiKeyPrefix(apiKey: string): string {
  const clean = apiKey.trim();
  if (clean.length <= 12) return "[REDACTED]";
  return `${clean.slice(0, 12)}…`;
}

export interface ResolvedAuth {
  apiKey: string;
  source: "key-file" | "env" | "config";
  baseUrl?: string;
}

export function resolveApiKey(params: {
  keyFile?: string;
  env?: Record<string, string | undefined>;
}): ResolvedAuth | null {
  const env = params.env ?? process.env;

  if (params.keyFile) {
    const key = readKeyFromFile(params.keyFile);
    if (!key) return null;
    return { apiKey: key, source: "key-file" };
  }

  const envKey = env.SJR_API_KEY?.trim();
  if (envKey) {
    return { apiKey: envKey, source: "env" };
  }

  const stored = readStoredConfig(env);
  if (stored.apiKey) {
    return {
      apiKey: stored.apiKey,
      source: "config",
      baseUrl: stored.baseUrl,
    };
  }

  return null;
}
