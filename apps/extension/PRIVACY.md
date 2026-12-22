# Privacy Policy — SJr Short Browser Extension

_Last updated: December 2026_

The SJr Short browser extension is designed around strict data minimization.

## What Data Is Sent to SJr Short
- **Only URLs you explicitly choose to shorten** (via the popup, context menu, or keyboard shortcut), along with optional metadata you provide (page title, custom alias, selected tag, selected custom domain).
- **Exact-match duplicate checks** for the active tab URL only when you open the extension popup while signed in.
- **API key revocation** (`DELETE /api/v1/keys/:id`) when you click **Sign out** in Settings.

## What Data Is Stored Locally
The extension stores the following data strictly in your browser's local storage (`chrome.storage.local` / `browser.storage.local`, **never** synced across devices via `storage.sync`):
- Your scoped SJr Short API key (`links:read`, `links:write`, `stats:read`) and connected workspace metadata.
- A cache of your last 10 recent short links per connected workspace for fast popup rendering.
- Your extension preferences (default domain, auto-copy toggle, notifications toggle, and theme).

## What We Never Collect or Do
- We **never** read or transmit your browsing history or background tabs.
- We **never** inject content scripts into websites you visit.
- We **never** request `<all_urls>` or broad `tabs` permissions.
- We **never** sell, rent, or share data with third-party advertisers or data brokers.
- We **never** log your API key or raw IP address.

## Revoking Access & Deleting Data
- Click **Sign out** in the extension's **Settings** page to revoke your extension API key on the server and wipe local storage.
- You can also revoke the key remotely at any time from **SJr Short Dashboard → Developers → API Keys** (look for **Browser extension**).

Full platform privacy policy: `https://<your-sjrshort-host>/privacy`.

