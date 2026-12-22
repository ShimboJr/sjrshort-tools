# Publishing `sjrshort` (CLI) to npm with OIDC Provenance

Do **not** publish with long-lived npm tokens. Publish from the standalone public repository via GitHub Actions **OIDC Trusted Publishing** with Sigstore provenance (`--provenance`).

## Prerequisites
1. Confirm npm package name availability (`sjrshort` or scoped `@sjrshort/cli`).
2. Enable 2FA on your npm account (`npm profile enable-2fa auth-and-writes`).
3. Configure an **npm Trusted Publisher** on `npmjs.com` pointing to your public GitHub repo and `.github/workflows/publish-cli.yml`.

## Pre-release checklist
```bash
pnpm --filter @sjrshort/api-client build
pnpm --filter sjrshort build
pnpm --filter sjrshort typecheck
pnpm --filter sjrshort test
# Confirm dist/ contains NO .map files
ls -la packages/cli/dist
```

## GitHub Actions Release Workflow (OIDC Provenance)
Generated automatically in the exported public repo by `scripts/export-public.ts` with SHA-pinned actions, `permissions: { contents: read, id-token: write }`, Node 24, and `npm publish --provenance --access public`.
