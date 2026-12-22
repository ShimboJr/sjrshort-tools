import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(__dirname, "..");
const distDir = path.join(pkgRoot, "dist");
const pkgJson = JSON.parse(
  fs.readFileSync(path.join(pkgRoot, "package.json"), "utf8"),
);

fs.rmSync(distDir, { recursive: true, force: true });
fs.mkdirSync(distDir, { recursive: true });

// Exclude source maps from the published CLI bundle (smallest install & no source leaks).
// Bundle `@sjrshort/api-client` directly into the single-file CLI; keep `qrcode` external
// as a tiny pure-JS runtime dependency so CJS/ESM interop works across all Node LTS versions.
const sharedConfig = {
  bundle: true,
  platform: "node",
  target: "node20",
  format: "esm",
  external: ["qrcode"],
  define: {
    __SJR_PKG_VERSION__: JSON.stringify(pkgJson.version ?? "0.1.0"),
  },
  sourcemap: false,
  minify: false,
  logLevel: "info",
};

await esbuild.build({
  ...sharedConfig,
  entryPoints: [path.join(pkgRoot, "src", "cli.ts")],
  outfile: path.join(distDir, "cli.js"),
  banner: {
    js: "#!/usr/bin/env node",
  },
});

await esbuild.build({
  ...sharedConfig,
  entryPoints: [path.join(pkgRoot, "src", "index.ts")],
  outfile: path.join(distDir, "index.js"),
});

try {
  fs.chmodSync(path.join(distDir, "cli.js"), 0o755);
} catch {
  // No-op on Windows
}
