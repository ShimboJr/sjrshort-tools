# Release & Store Publishing Guide — SJr Short Extension

## 1. Build & Packaging Scripts

Run from the repo root (set `VITE_API_BASE_URL` to your production host, e.g. `https://sjrshort.com`):

```bash
# Regenerate OpenAPI shared types & PNG icons
pnpm shared:generate
pnpm --filter @sjr-short/extension icons

# Build unpacked directories
VITE_API_BASE_URL=https://sjrshort.com pnpm --filter @sjr-short/extension build:chrome
VITE_API_BASE_URL=https://sjrshort.com pnpm --filter @sjr-short/extension build:edge
VITE_API_BASE_URL=https://sjrshort.com pnpm --filter @sjr-short/extension build:firefox

# Build store-ready ZIP packages (including Firefox sources zip)
VITE_API_BASE_URL=https://sjrshort.com pnpm --filter @sjr-short/extension zip
```

Outputs are created under `apps/extension/.output/`:
- `sjr-short-extension-<version>-chrome.zip` (Chrome Web Store)
- `sjr-short-extension-<version>-edge.zip` (Microsoft Edge Add-ons)
- `sjr-short-extension-<version>-firefox.zip` (Firefox AMO upload)
- `sjr-short-extension-<version>-sources.zip` (Firefox AMO source review archive)

## 2. Versioning Rules
- Follow Semantic Versioning (`MAJOR.MINOR.PATCH`) in both `apps/extension/package.json` and `apps/extension/wxt.config.ts` (`manifest.version`).
- Bump `PATCH` for bug fixes/security patches, `MINOR` for new popup/options features, and `MAJOR` for breaking manifest or API changes.
- Tag releases in git as `ext-vX.Y.Z` before uploading to stores.

## 3. Store Listing Copy

**Name:** `SJr Short - URL Shortener & QR Code Maker`

**Short Description (<= 132 chars):**
> One-click URL shortener & QR code generator. Create custom short links, use branded domains, and manage workspace URLs fast.

**Long Description:**
> SJr Short for your browser lets you turn any web page, hyperlink, or selected URL into a clean, trackable short link in under a second — without leaving your tab.
>
> Key features:
> - One-click popup shortening with automatic clipboard copy and duplicate detection ("Use existing short link")
> - Instant QR code preview & high-resolution PNG download
> - Custom back-half aliases, workspace tags, and custom branded domains
> - Team workspace switching with scoped, revocable API keys
> - Right-click context menu ("Shorten this link", "Shorten this page", "Shorten selected text as URL")
> - Keyboard shortcut (`Ctrl+Shift+S` / `Cmd+Shift+S`) with a 2-second green badge confirmation
> - Built for privacy: zero content scripts, no browsing history access, and local-only token storage

**Privacy Policy URL:** `https://sjrshort.com/privacy` (update to match your production `BASE_URL`).

## 4. Store Screenshot Specifications (1280×800 PNG, 24-bit, no alpha)
1. **01-popup-shorten.png (1280×800)** — *"Shorten any tab in one click with auto-copy and recent link history."* (Light mode popup open over a clean documentation page showing pre-filled URL, big monospace short link result, and recent links.)
2. **02-qr-and-custom-domain.png (1280×800)** — *"Use your custom branded domain, tags, and instant downloadable QR codes."* (Popup showing expanded Custom alias/domain/tag panel and inline QR preview with Download PNG button.)
3. **03-duplicate-and-workspaces.png (1280×800)** — *"Smart duplicate detection and seamless team workspace switching."* (Popup displaying the "Already shortened — Use existing short link" banner and Workspace selector.)
4. **04-context-menu-dark.png (1280×800)** — *"Right-click any link, page, or highlighted URL — or press Ctrl+Shift+S."* (Dark mode browser window with right-click menu highlighting "Shorten this link" and the green `✓` toolbar badge.)
5. **05-settings-privacy.png (1280×800)** — *"Scoped API keys you control — revoke anytime in Settings or Dashboard."* (Options page showing connected workspace, auto-copy/notification toggles, theme picker, and Sign out button.)

## 5. Reviewer Permission Justification Copy
Paste these justifications into the Chrome Web Store / Edge / AMO review forms:
- **`activeTab`**: Needed exclusively to read the URL and title of the active tab when the user clicks the toolbar icon, right-clicks a page, or presses the keyboard shortcut to shorten it.
- **`contextMenus`**: Adds three user-initiated right-click actions ("Shorten this link", "Shorten this page", "Shorten selected text as URL").
- **`storage`**: Stores the user's scoped API key, preferences, and 10 cached recent links strictly in `storage.local`.
- **`clipboardWrite`**: Copies newly created short URLs to the clipboard when requested or when Auto-copy is enabled.
- **`identity`**: Launches `identity.launchWebAuthFlow` to authenticate with the user's SJr Short account and return a scoped, workspace-bound API key via the verified browser redirect URL fragment.
- **`notifications` (optional)**: Requested at runtime only if the user enables desktop notifications in the Options page to confirm quick-shorten actions.
- **Host permission (`https://sjrshort.com/*`)**: Used exclusively to communicate with the SJr Short REST API (`/api/v1/*`). No other origins are accessed and no content scripts are injected.
- **Remote code**: None. All JavaScript and CSS are bundled locally at build time; strict MV3 CSP (`script-src 'self'`).

## 6. Store-by-Store Publishing Checklists

### Chrome Web Store
- [ ] Verify `VITE_API_BASE_URL=https://sjrshort.com pnpm --filter @sjr-short/extension zip:chrome` succeeds cleanly.
- [ ] Upload `sjr-short-extension-<version>-chrome.zip` in the Chrome Web Store Developer Dashboard.
- [ ] Complete **Privacy practices** tab: paste permission justifications above, declare single purpose ("URL shortening and QR code generation via SJr Short"), certify no data sale/ads, set Privacy Policy URL.
- [ ] Upload 128×128 icon (`public/icon/128.png`) and the 5 `1280×800` screenshots.
- [ ] Submit for review.

### Microsoft Edge Add-ons
- [ ] Build `sjr-short-extension-<version>-edge.zip` (`zip:edge`).
- [ ] Upload package in Microsoft Partner Center → Microsoft Edge Add-ons.
- [ ] Fill store listing, privacy policy URL, screenshots, and **Notes for certification** (include a demo SJr Short test account or note that Google OAuth sign-in is required on `/extension/auth`).
- [ ] Submit for certification.

### Firefox Add-ons (AMO)
- [ ] Verify `browser_specific_settings.gecko.id` is `extension@sjrshort.com` in `wxt.config.ts`.
- [ ] Run `VITE_API_BASE_URL=https://sjrshort.com pnpm --filter @sjr-short/extension zip:firefox` to produce both `sjr-short-extension-<version>-firefox.zip` and `sjr-short-extension-<version>-sources.zip`.
- [ ] Upload the built `.zip` on `addons.mozilla.org/developers` and attach the `-sources.zip` archive when prompted ("Does your add-on require source code? → Yes").
- [ ] Provide exact reproducible build instructions for AMO reviewers:
  1. Node.js 22+ and `pnpm@10.34.9`
  2. `pnpm install --frozen-lockfile`
  3. `VITE_API_BASE_URL=https://sjrshort.com pnpm --filter @sjr-short/extension build:firefox`
  4. Compare `apps/extension/.output/firefox-mv3/` against the submitted package.
- [ ] Submit for AMO review.

## 7. Post-Release Smoke Test
1. Install published extension from the store in a clean browser profile.
2. Click toolbar icon → **Connect SJr Short account** → complete `/extension/auth` → verify popup shows connected workspace & recent links.
3. Visit `https://example.com` → click toolbar icon → press Enter → verify short link returns in `< 2 s`, auto-copies to clipboard, green `✓` badge flashes for 2 s, and QR code renders & downloads PNG.
4. Re-open popup on `https://example.com` → verify **"Use existing short link"** banner appears.
5. Right-click a hyperlink → **Shorten this link** → verify badge flash & recent links update.
6. Press `Ctrl+Shift+S` (`Cmd+Shift+S` on macOS) → verify active tab shortens.
7. Open **Dashboard → Developers** → revoke the **Browser extension** key → re-open popup → verify **"Session expired — reconnect"** state appears immediately.
8. Reconnect, then open extension **Settings** → click **Sign out** → verify key disappears/revokes in **Dashboard → Developers**.

