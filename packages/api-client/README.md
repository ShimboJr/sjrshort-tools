# `@sjrshort/api-client`

Zero-dependency TypeScript HTTP client for the [SJr Short](https://sjrshort.com) public REST API (`/api/v1/*`), shared by `@sjrshort/mcp`, `@sjrshort/cli`, and the SJr Short GitHub Action.

## Features
- Strict base URL validation (`https://` everywhere; `http://localhost` for local development only; rejects embedded credentials).
- Standard `User-Agent` and `X-SJR-Client: <name>/<version>` headers.
- Per-request timeouts, `Idempotency-Key` support on creates, and retry/backoff honouring `Retry-After` on safe requests only.
- Typed `SjrApiError` (`auth`, `forbidden`, `rate_limited`, `plan_limit`, `validation`, `unsafe_url`, `not_found`, `conflict`, `network`, `timeout`, `server`).
- Automatic API key redaction in all error messages, dry-run previews, and debug logs.

## Usage

```ts
import { HttpSjrApiClient } from "@sjrshort/api-client";

const client = new HttpSjrApiClient({
  baseUrl: "https://sjrshort.com",
  apiKey: process.env.SJR_API_KEY!,
  clientName: "cli",
  clientVersion: "0.1.0",
});

const link = await client.createLink({ url: "https://example.com/docs" });
```
