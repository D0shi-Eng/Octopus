# Security Policy · سياسة الأمان

## Supported versions · الإصدارات المدعومة

| Version | Supported |
|---|---|
| 0.2.x | ✅ |
| < 0.2 | ❌ |

## Reporting a vulnerability · الإبلاغ عن ثغرة

Please **do not open a public issue**. Use GitHub private vulnerability reporting:
**Security → Report a vulnerability** on https://github.com/D0shi-Eng/Octopus.

يُرجى **عدم فتح بلاغ عام**. استخدم الإبلاغ الخاص في GitHub من تبويب **Security → Report a vulnerability**.

Include the affected version, steps to reproduce, impact, and a minimal proof (no live exploitation of third-party systems).
We aim to acknowledge reports within 7 days and to publish a fix or mitigation once it is verified.

## Security model · نموذج الأمان

- The renderer runs with `sandbox`, `contextIsolation`, no Node integration, and a CSP without `unsafe-eval`. Every IPC call checks the sender frame.
- Octopus never writes into the scanned repository. State lives in the app's user-data folder; files planted inside a repository (for example `.octopus/memory.json`) are ignored.
- Project commands (tests, lint) run by default in a Docker container with `--network none`, `--cap-drop ALL`, `--read-only`, `no-new-privileges` and resource limits, on a temporary copy. Running them on the host requires an explicit setting.
- Child processes run without a shell, from an allow-list, with provider API keys removed from their environment.
- Provider keys are stored through Electron `safeStorage` (OS keychain) and are never shown again.
- Model output is untrusted: findings must reference an inventoried file, secrets are redacted, and a model verifier vote counts only when it quotes the cited source line verbatim.

## Out of scope

- Findings in `examples/` and `bench/corpus/`: these projects are intentionally vulnerable fixtures, and every key in them is fake.
