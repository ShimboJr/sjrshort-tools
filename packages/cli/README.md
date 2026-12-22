# `sjrshort` — Official SJr Short CLI

Fast, CI-friendly command-line tool for [SJr Short](https://sjrshort.com). Shorten URLs, bulk-create from `stdin`, inspect click & QR scan analytics, and export scannable SVG/PNG QR codes.

- **Zero telemetry.** Only standard `User-Agent` and `X-SJR-Client: cli/<version>` headers are sent on normal API calls.
- **CI-first design:** never prompts interactively, respects `NO_COLOR` and non-TTY streams, uses deterministic exit codes, and emits a stable `--json` schema.

## Quickstart

**macOS / Linux (Bash / Zsh):**
```bash
export SJR_API_KEY="sjr_live_..."
npx -y sjrshort https://example.com/release-notes
```

**Windows (PowerShell):**
```powershell
$env:SJR_API_KEY = "sjr_live_..."
npx -y sjrshort https://example.com/release-notes
```

**Windows (Command Prompt / CMD):**
```cmd
set SJR_API_KEY=sjr_live_...
npx -y sjrshort https://example.com/release-notes
```

Or install globally: `npm install -g sjrshort`

### Authentication

Anonymous creation is **not supported** by the CLI (it requires browser Cloudflare Turnstile verification). Create a scoped API key in **SJr Short → Dashboard → Developers** (use the **CI / automation** preset for `links:write` only) and supply it via one of:

1. `--key-file <path>` — reads the first non-comment line from a file
2. `SJR_API_KEY` environment variable *(recommended for CI/CD)*
3. Local config file (`0600` owner-only permissions):
   ```bash
   # macOS / Linux
   SJR_API_KEY="sjr_live_..." sjrshort auth set

   # Windows PowerShell
   $env:SJR_API_KEY = "sjr_live_..."; sjrshort auth set
   ```

*(Interactive OAuth `login` is not yet available.)*

## Commands

```bash
sjrshort <url> [--alias slug] [--title "..."] [--tag a --tag b] [--domain go.acme.com] [--expires 2027-01-01T00:00:00Z]
sjrshort create <url1> <url2> ...
cat urls.txt | sjrshort --plain
sjrshort get <code>
sjrshort list --tag launch --limit 25 --json
sjrshort stats <code> --range 30d --json
sjrshort qr <code> --output poster.svg
sjrshort qr <code> --output poster.png --size 1024
sjrshort whoami
sjrshort auth status | set | unset
sjrshort version
```

## Stable `--json` Output Schema

Every `--json` response uses a consistent top-level envelope:

```json
{
  "ok": true,
  "command": "create",
  "data": {
    "id": 42,
    "code": "launch",
    "short_url": "https://sjrshort.com/launch",
    "long_url": "https://example.com/launch",
    "title": "Launch",
    "status": "active",
    "tags": ["release"],
    "created_at": "2026-12-22T00:00:00.000Z",
    "expires_at": null,
    "click_count": 0
  }
}
```

Errors return:

```json
{
  "ok": false,
  "command": "create",
  "error": {
    "code": "RATE_LIMITED",
    "message": "SJr Short API rate limit exceeded. Retry after ~30s.",
    "exit_code": 4,
    "status": 429,
    "kind": "rate_limited"
  }
}
```

## Exit Codes

| Code | Meaning |
|---|---|
| `0` | Success |
| `1` | General or server error (`5xx`, `404`) |
| `2` | Usage, invalid argument, or config error |
| `3` | Authentication or permission error (`401`, `403`, missing key) |
| `4` | Rate limit (`429`) or plan limit (`402` / `UPGRADE_REQUIRED`) |
| `5` | Network or timeout error |
| `6` | Validation, unsafe URL, alias conflict, or partial bulk failure |
