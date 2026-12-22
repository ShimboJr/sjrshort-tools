import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

declare const __SJR_PKG_VERSION__: string | undefined;

function resolvePackageVersion(): string {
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

export const PACKAGE_NAME = "@sjrshort/mcp";
export const PACKAGE_VERSION = resolvePackageVersion();
export const USER_AGENT = `sjrshort-mcp/${PACKAGE_VERSION}`;
export const CLIENT_HEADER = `mcp/${PACKAGE_VERSION}`;
