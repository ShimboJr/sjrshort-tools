import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

declare const __SJR_PKG_VERSION__: string | undefined;

function resolveCliVersion(): string {
  if (typeof __SJR_PKG_VERSION__ === "string" && __SJR_PKG_VERSION__) {
    return __SJR_PKG_VERSION__;
  }
  try {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const pkg = JSON.parse(
      fs.readFileSync(path.resolve(here, "..", "package.json"), "utf8"),
    ) as { version?: string };
    if (pkg.version) return pkg.version;
  } catch {
    // Fallback when running in an environment without package.json nearby
  }
  return "0.1.0";
}

export const CLI_NAME = "sjrshort";
export const CLI_VERSION = resolveCliVersion();
export const CLI_CLIENT_NAME = "cli";
export const CLI_BULK_MAX_PER_CALL = 100;
