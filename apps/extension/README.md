# SJr Short Browser Extension (Chrome, Edge, Firefox)

Cross-browser Manifest V3 extension built with **WXT**, React 19, TypeScript (strict), and Tailwind CSS v4. Communicates exclusively with the SJr Short public REST API (`/api/v1/*`) using a scoped, workspace-bound API key.

## Why WXT?
WXT compiles clean, reproducible Manifest V3 bundles for **Chrome**, **Edge**, and **Firefox** from one codebase, supports React 19 + Tailwind CSS v4 via Vite, provides typed WebExtension polyfills (`wxt/browser`), and generates both store `.zip` archives and Firefox AMO source archives out of the box.

## Minimal Permissions (and Why Each Is Required)

| Permission | Scope | Justification |
| --- | --- | --- |
| `activeTab` | Required | Reads the active tab's URL and page title **only** when the user explicitly clicks the toolbar icon, triggers the keyboard shortcut (`Ctrl/Cmd+Shift+S`), or clicks a context menu item. Replaces broad `tabs` / `<all_urls>` access. |
| `contextMenus` | Required | Adds **Shorten this link**, **Shorten this page**, and **Shorten selected text as URL** to the browser right-click menu. |
| `storage` | Required | Persists the scoped API key, workspace metadata, preferences, and cached recent links in `storage.local` (never `storage.sync`). |
| `clipboardWrite` | Required | Copies newly shortened URLs to the clipboard when Auto-copy is enabled or the user clicks Copy. |
| `identity` | Required | Runs the secure OAuth-style sign-in handoff (`identity.launchWebAuthFlow`) to mint a scoped API key for a chosen workspace without handling Google credentials in the extension. |
| `notifications` | **Optional** (runtime) | Requested only when the user enables desktop notifications in Settings; shows confirmation after quick-shorten actions (gracefully falls back to a 2-second green `✓` badge flash). |
| `host_permissions` (`<BASE_URL>/*` only) | Required | Grants fetch access solely to the SJr Short API host — **never** `<all_urls>`, and **zero** content scripts are injected on web pages. |

## Development & Building

From the repository root:

```bash
# 2. Regenerate 16/32/48/128 PNG icons from SVG source
pnpm --filter @sjr-short/extension icons

# 3. Live development (points at localhost:3000)
VITE_API_BASE_URL=http://localhost:3000 pnpm ext:dev

# 4. Production builds & release zips for Chrome, Edge, and Firefox
VITE_API_BASE_URL=https://sjrshort.com pnpm ext:build:chrome
VITE_API_BASE_URL=https://sjrshort.com pnpm ext:build:edge
VITE_API_BASE_URL=https://sjrshort.com pnpm ext:build:firefox
VITE_API_BASE_URL=https://sjrshort.com pnpm ext:zip
```

### Loading Unpacked Locally
- **Chrome / Edge**: Open `chrome://extensions` (or `edge://extensions`), enable **Developer mode**, click **Load unpacked**, and select `apps/extension/.output/chrome-mv3` (or `edge-mv3`).
- **Firefox**: Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on…**, and select `apps/extension/.output/firefox-mv3/manifest.json`.

For local development against `http://localhost:3000`, set `VITE_API_BASE_URL=http://localhost:3000` when building the extension.

