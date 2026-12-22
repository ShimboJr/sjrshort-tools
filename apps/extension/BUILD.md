# Reproducible Build Instructions — SJr Short Browser Extension

This document provides exact, deterministic build steps for reviewers (including **Mozilla Add-ons / AMO source-code review**) and contributors building the SJr Short Manifest V3 browser extension for **Firefox**, **Chrome**, and **Microsoft Edge**.

---

## 1. Security & Reviewer Guarantees

- **Zero embedded secrets:** No API keys, OAuth client secrets, or private tokens are bundled into the extension. Users authenticate interactively via `identity.launchWebAuthFlow` to mint a workspace-scoped API key stored exclusively in `storage.local`.
- **Zero remote code:** All JavaScript, CSS, and icon assets are compiled locally at build time. The Manifest V3 CSP is strictly `script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none';`.
- **Zero obfuscation or vendored binary blobs:** Built exclusively from TypeScript/React source files and public npm dependencies declared in `package.json` and pinned in `pnpm-lock.yaml`.
- **Public REST API only:** Communicates solely with `https://sjrshort.com/api/v1/*` (or the build-time `VITE_API_BASE_URL` origin).

---

## 2. Build Environment Requirements

| Tool | Exact / Minimum Version |
| --- | --- |
| Operating System | Linux (Ubuntu 22.04+ / 24.04), macOS 14+, or Windows 11 |
| Node.js | **Node.js 22 LTS** or **Node.js 24 LTS** (tested on Node 22.x and 24.x) |
| pnpm | **pnpm 10.34.9** (declared in root `packageManager`) |

Install exact pnpm via Corepack:

```bash
corepack enable
corepack prepare pnpm@10.34.9 --activate
node -v
pnpm -v
```

---

## 3. Clean Build From Source (Firefox AMO Verification)

Run all commands from the repository root (or the extracted Firefox `-sources.zip` root):

```bash
# 1. Install exact locked dependencies (no network post-install modifications)
pnpm install --frozen-lockfile

# 2. Verify TypeScript types and unit tests
pnpm --filter @sjr-short/extension typecheck
pnpm --filter @sjr-short/extension test

# 3. Build the Firefox Manifest V3 bundle
VITE_API_BASE_URL=https://sjrshort.com pnpm --filter @sjr-short/extension build:firefox
```

### Expected Output Layout

The compiled unpacked extension is written to:

```text
apps/extension/.output/firefox-mv3/
  manifest.json
  background.js
  popup.html
  options.html
  chunks/
  assets/
  icon/{16,32,48,128}.png
  _locales/en/messages.json
```

To generate the store-ready ZIP and AMO source archive directly:

```bash
VITE_API_BASE_URL=https://sjrshort.com pnpm --filter @sjr-short/extension zip:firefox
```

This writes:
- `apps/extension/.output/sjr-short-extension-<version>-firefox.zip`
- `apps/extension/.output/sjr-short-extension-<version>-sources.zip`

Compare the contents of `apps/extension/.output/firefox-mv3/` against the uploaded `.zip` archive using `diff -ru`.

---

## 4. Building for Chrome and Microsoft Edge

```bash
# Chrome MV3
VITE_API_BASE_URL=https://sjrshort.com pnpm --filter @sjr-short/extension build:chrome
VITE_API_BASE_URL=https://sjrshort.com pnpm --filter @sjr-short/extension zip:chrome

# Microsoft Edge MV3
VITE_API_BASE_URL=https://sjrshort.com pnpm --filter @sjr-short/extension build:edge
VITE_API_BASE_URL=https://sjrshort.com pnpm --filter @sjr-short/extension zip:edge
```

---

## 5. Regenerating PNG Icons From SVG Source

All toolbar icons (`public/icon/{16,32,48,128}.png`) are deterministically generated from `public/icon/icon.svg`:

```bash
pnpm --filter @sjr-short/extension icons
```

---

## 6. Local Development Against a Local Server

```bash
VITE_API_BASE_URL=http://localhost:3000 pnpm --filter @sjr-short/extension dev
# Or Firefox:
VITE_API_BASE_URL=http://localhost:3000 pnpm --filter @sjr-short/extension dev:firefox
```
