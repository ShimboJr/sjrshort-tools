# SJr Short Developer Tools

Open-source client SDKs, CLI, MCP server, and browser extension for **[SJr Short](https://sjrshort.com)**.

Every package in this repository talks exclusively to the SJr Short public REST API (`/api/v1/*`) using scoped, revocable workspace API keys.

## Packages

| Directory | Package | Description |
| --- | --- | --- |
| `packages/api-client` | `@sjrshort/api-client` | Shared zero-dependency HTTP client with strict HTTPS validation, retries, and secret redaction |
| `packages/cli` | `sjrshort` | CI-friendly URL shortener & QR export CLI (`npx sjrshort`) |
| `packages/mcp` | `@sjrshort/mcp` | Local stdio Model Context Protocol (MCP) server for AI assistants |
| `packages/shared` | `@sjr-short/shared` | Browser-safe URL validation, extension auth handoff helpers, and public OpenAPI types |
| `apps/extension` | `@sjr-short/extension` | Chrome, Edge, and Firefox Manifest V3 browser extension |

## Quickstart

```bash
pnpm install
pnpm build
pnpm test
```

### Shorten a URL with the CLI

```bash
export SJR_API_KEY="sjr_live_your_scoped_key"
npx sjrshort https://example.com/launch --plain
```

## Security Notes

- Always create dedicated, least-privilege API keys in **Dashboard -> Developers -> API Keys** (for example `links:write` only for CI).
- Never commit API keys to source control or pass them in untrusted fork pull requests.
- To report a vulnerability, see [SECURITY.md](./SECURITY.md).

## Trademarks & License

Code is licensed under the terms in [LICENSE](./LICENSE). The **SJr Short** name and logos are governed separately by [TRADEMARKS.md](./TRADEMARKS.md).
