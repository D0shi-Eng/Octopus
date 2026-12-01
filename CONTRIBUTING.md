# Contributing · المساهمة

Thank you for helping. شكراً لمساهمتك.

## Workflow · سير العمل

1. Fork and branch from `develop`. Do not open pull requests against `main`.
2. Write a failing test first (RED), make it pass (GREEN), then run the full suite.
3. Before opening a pull request, all of these must pass locally:

```bash
npm ci
npm run typecheck
npm test
npm run bench     # acceptance: no confirmed false positive, claims precision >= 0.95, confirmed recall >= 0.8
npm run build
```

4. Describe the evidence in the pull request: tests added, and before/after numbers if behavior changed.

## Rules · القواعد

- **No unverified claims.** A detector change that affects verdicts comes with a labeled case in `bench/corpus` and `bench/labels.json`.
- **Never weaken a gate** to make a number go up. A "confirmed" verdict needs two independent engines and evidence that fits the finding's type.
- **Clean Architecture:** `src/core/domain` has no I/O; adapters live in `scanners`, `providers`, `cli` and `sandbox`; the renderer never touches the disk.
- **No secrets and no user data** in commits. Test fixtures use obviously fake values.
- User-facing text exists in both Arabic and English.

## Adding an agent or a rule

- Agents: edit `scripts/seeds/*.mjs`, then `npm run catalog`. Language patterns go per language family in `scripts/seeds/language-regex.mjs`; do not copy one regex into every language.
- Semantic rules: `src/core/analysis/semantic.ts`, with a test in `tests/verification.test.ts`.
- Semgrep rules: `catalog/semgrep/offline.yml`; validate with `semgrep --validate --config catalog/semgrep/offline.yml --metrics=off`.
