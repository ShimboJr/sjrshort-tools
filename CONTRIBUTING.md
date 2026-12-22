# Contributing to SJr Short Developer Tools

Thank you for contributing!

## Developer Certificate of Origin (DCO)

Every commit must include a `Signed-off-by` trailer certifying you have the right to submit the contribution under the project license:

```bash
git commit -s -m "feat(cli): add helpful option"
```

## Local Setup & Verification

```bash
pnpm install
pnpm typecheck
pnpm build
pnpm test
```

## Coding Standards

- TypeScript strict mode; keep runtime dependencies minimal.
- Never log, echo, or commit API keys or secrets.
- Add unit/integration tests for every new flag, endpoint call, or bug fix.
- Keep pull requests focused and follow conventional commit titles (`feat:`, `fix:`, `docs:`, `chore:`).
