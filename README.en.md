<p align="center"><img src="docs/assets/cover.png" alt="Octopus — evidence-based audit desk" width="100%"></p>

<p align="center">
  <a href="README.md"><img alt="العربية" src="https://img.shields.io/badge/اللغة-العربية-314037?style=for-the-badge"></a>
  <a href="README.en.md"><img alt="English" src="https://img.shields.io/badge/Language-English-ef6d4a?style=for-the-badge"></a>
</p>

<p align="center">
  <img alt="License" src="https://img.shields.io/badge/license-Apache--2.0-8fbfa2">
  <img alt="Version" src="https://img.shields.io/badge/version-0.3.1-e4c27a">
  <img alt="Platform" src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-8eb4c4">
  <img alt="SARIF" src="https://img.shields.io/badge/SARIF-2.1.0-93a89c">
  <img alt="SBOM" src="https://img.shields.io/badge/SBOM-CycloneDX%201.5-93a89c">
</p>

# Octopus

A desktop app that reviews code written by AI or by developers **with evidence, not impressions**. It collects claims from several independent engines, runs them through four verification gates, and only calls a finding "confirmed" when at least two independent engines agree and the evidence fits the finding's type: a traced flow from an untrusted source for injection classes, or the literal value in source for configuration and secret classes.

<p align="center"><img src="docs/assets/screenshots/e2e-report-gates.png" alt="Report screen with the four gates" width="90%"></p>

## Contents

- [What it does](#what-it-does)
- [Measured results](#measured-results-040)
- [Architecture](#architecture)
- [Workflow and verification gates](#workflow-and-verification-gates)
- [Engines, tools, agents and skills](#engines-tools-agents-and-skills)
- [Install](#install)
- [Usage](#usage)
- [Settings](#settings)
- [Development and testing](#development-and-testing)
- [Known limits](#known-limits)
- [Security and license](#security-and-license)

## What it does

1. **Inventories the project** and detects languages and frameworks, then selects only the catalog agents that match the stack.
2. **Detects with several independent engines**: catalog patterns, a semantic analyzer with data-flow tracing, semgrep, gitleaks, osv-scanner, npm audit, a binary scanner, and model agents when a provider is configured.
3. **Verifies** every claim through four gates and drops claims that point at a comment or a missing line.
4. **Writes an honest report**: confirmed, needs validation, hardening, rejected. Exports Markdown, HTML, PDF and SARIF 2.1.0, plus a CycloneDX 1.5 SBOM.
5. **Proposes small safe patches** you accept or reject, with a snapshot, a git branch and full rollback, then rescans and runs the project's tests **inside an isolated Docker container** by default.
6. **Writes nothing inside the scanned repository**: memory, snapshots and audit records live in the app's data folder.

## Measured results (0.7.0)

Real measurements with class-aware one-to-one scoring (`npm run bench`; external suites in `bench/owasp.bench.ts` and `bench/juliet.bench.ts`). "Confirmed" passed the gates; "claims" is everything not rejected.

| Set | Confirmed P / R | Claims P / R | Note |
|---|---|---|---|
| Reference `bench/corpus` (21 vulnerabilities) | 1.000 / 0.905 | 0.955 / 1.000 | exposed during development |
| Regression set `bench/corpus-blind` | — | — | was "blind" in 0.3.0; now exposed by analysis, so it is not evidence of generalization |
| Sealed holdout v2 (outside the repo) | 1.000 / 0.500 | 0.850 / 0.708 | measured once in 0.4.0, now spent |
| Sealed holdout blind4 (built by Codex, 30 vulnerabilities) | 0.750 / 0.200 | 0.526 / 0.667 | measured once in 0.4.0 and 0.5.0; a dev set in 0.6.0 (claims now 30/13/0) |
| Sealed holdout blind5 (built by Codex, 24 vulnerabilities, unread before measuring) | 1.000 / 0.208 | 0.529 / 0.750 | measured once: 0.5.0 was 1.000/0.250 and 0.583/0.583 — a mixed result |
| Sealed holdout blind6 (built by Codex, 18 vulnerabilities, half crossing files/objects) | 1.000 / 0.111 | 0.706 / 0.667 | measured once: 0.6.0 was 1.000/0.111 and 0.667/0.667 — a small gain |

| External suite | Confirmed | Claims |
|---|---|---|
| OWASP BenchmarkPython (covered classes) | Youden **0.191** (TPR 0.266, FPR 0.075) | Youden 0.065 |
| OWASP BenchmarkJava 1.2 (covered classes) | Youden 0.042 (FPR 0.004) | Youden **0.444** (TPR 0.741, FPR 0.297; was 0.105) |
| Juliet Java 1.3 (7 CWEs, 7,357 cases) | TPR 0.007, FPR 0.003 | TPR 0.337, FPR **0.284** (0.431 in 0.4.0, 0.319 in 0.6.0) |

- The confirmed tier is conservative: very few false positives on every suite, limited coverage.
- 0.6.0: constant-condition path sensitivity, element/key-precise lists and maps, function summaries in the same file and across modules (`Module.fn`), and the response type on the sink's path. False positives did not rise on any dev set or on OWASP.
- 0.7.0: class-field and module constants in conditions, calls through injected/typed objects and single interface implementations, callbacks, call-site constants, and helpers imported by name. Three Codex reviews (27 defects) fixed with tests.
- Still open: "confirmed" needs two engines or an execution proof, so its recall stays low without semgrep/CodeQL or a model; reflection, dynamic dispatch with several implementations, and data stored in fields and read in another method are not followed.
- Numbers measure behavior on known cases and do not promise the same accuracy on every project. Details in `bench/results/`.

## Architecture

```mermaid
flowchart TB
  subgraph UI["Renderer (sandbox · CSP without unsafe-eval)"]
    Home[Home] --> Report[Report and verdicts]
    Report --> Fix[Fix]
    Settings[Settings]
  end
  UI -- "IPC with sender check" --> Main["Main process (Electron)"]
  Main --> Scan["orchestrator/scan"]
  Main --> FixS["orchestrator/fix-session"]
  subgraph Detect["Detection"]
    Cat["Catalog patterns<br/>524 agents"]
    Sem["analysis/semantic<br/>+ taint + branches + containers<br/>+ summaries (cross-file)"]
    TS["analysis/syntax (Tree-sitter)<br/>+ cross-file callgraph"]
    Arch["architecture<br/>structural defects"]
    Ext["scanners: semgrep · gitleaks<br/>osv-scanner · npm audit · AV<br/>CodeQL (optional) · SARIF"]
    LLM["agents/llm-runner<br/>(optional · CLIs in an empty temp folder, no tools)"]
  end
  Scan --> Detect
  Detect --> Verify["verify/pipeline<br/>4 gates"]
  MV["verify/model-verifier<br/>adversarial"] -.-> Verify
  PoC["poc: JS/Python harnesses<br/>Docker, no network"] --> Verify
  Verify --> Audit["skills/run-audit<br/>records + schema validators"]
  Verify --> Out["report: md · html · pdf · SARIF · SBOM"]
  FixS --> Sandbox["sandbox/docker<br/>no network · no capabilities"]
  Scan --> State[("state/paths<br/>userData/projects/&lt;hash&gt;")]
  FixS --> State
```

| Layer | Path | Responsibility |
|---|---|---|
| Domain | `src/core/domain` | Finding, verification, report and limit types. No I/O. |
| Analysis | `src/core/analysis` | Lexer, Tree-sitter syntax trees for 11 languages, cross-file call graph with per-parameter summaries, independent semantic analyzer. |
| Proof | `src/core/poc` | Generated JS and Python proof harnesses run in a network-less container, with a per-run random key that prevents forged results. |
| Structure | `src/core/architecture` | God files, long functions, dead exports, phantom functions, broken imports, unwired IPC channels, import cycles. |
| Verification | `src/core/verify` | Claim clustering, the four gates, the adversarial model verifier. |
| Orchestration | `src/core/orchestrator` | Parallel scan round, fix session and loop. |
| Adapters | `src/core/scanners` · `providers` · `cli` · `sandbox` | External tools, model providers, official CLIs, Docker. |
| Reports | `src/core/report` | Markdown, HTML, SARIF, SBOM. |
| State | `src/core/state` · `memory` | Project memory outside the repository. |
| UI | `src/main` · `src/preload` · `src/renderer` | Isolated Electron; the renderer never touches the disk. |

## Workflow and verification gates

```mermaid
flowchart LR
  A[Inventory and stack] --> B[Agent selection]
  B --> C1[Catalog patterns]
  B --> C2[Semantic analyzer + flow]
  B --> C3[External tools in parallel]
  B --> C4[Model agents in parallel]
  C1 & C2 & C3 & C4 --> D[Cluster by file·line·class]
  D --> G1{"1 · Source<br/>line exists? code, not comment?<br/>class fits file type?"}
  G1 -- no --> R[Rejected · not counted]
  G1 -- yes --> CP{"Constant-only proof?<br/>every write in the function is a literal"}
  CP -- yes --> R
  CP -- no --> G2{"2 · Flow<br/>untrusted source → sink"}
  G2 --> G3{"3 · Two independent engines"}
  G3 --> G4{"4 · Execution proof<br/>Docker, no network"}
  G4 --> V[Verdict]
  V --> Rep[Report + SARIF]
  Rep --> Fx[Safe patches you accept]
  Fx --> T[Project tests in Docker]
  T --> RS[Rescan and compare]
```

| Verdict | Condition |
|---|---|
| **Rejected** | Gate 1 failed (missing line, comment, sink only inside a string literal, class does not fit the file), or the call graph proves the function is unexported and every caller passes constants, or the constant-only proof shows every variable in the sink is a local assigned only literals. Shown separately with the evidence. |
| **Confirmed** | Gate 1 passed, not a test path, a traced flow (possibly across files), and (execution proof passed in the container **or** two independent engines with no failed proof). A proof that ran and did not reproduce blocks confirmation. |
| **Needs validation** | Everything else: one engine only, no traced flow, a test path, or a class without a verification model. |
| **Hardening** | Project-level notes (no tests, unpinned dependencies…). Not vulnerabilities. |
| **Structural** | An architectural defect (god file, phantom function, IPC channel without a handler…). Not a vulnerability and not part of vulnerability metrics. |
| **Vulnerable dependency** | Confirmed when an installed version matches an advisory from an authoritative database (npm audit / OSV). Reachability is not analyzed and is stated as such. |

**Anti-hallucination rules:**
- A model verifier vote is accepted only if it quotes the sink line **verbatim** from the file near the cited line; otherwise it is dropped and counted.
- A model vote never counts as the second witness when the other witness is also a model.
- Model findings must name a file from the inventory, have secrets redacted, and always carry low confidence.
- Gate 4 runs only with the "Docker container" policy; otherwise it stays `not_run` explicitly. The harness prints results with a random key removed from the environment before target code loads, and conflicting records are blocked.

## Engines, tools, agents and skills

| Component | Kind | What it actually does |
|---|---|---|
| Agent catalog (524) | Deterministic + model checklists | 103 language agents with family-specific patterns, 217 checklist-only language agents for the model, 108 framework agents, 88 security-topic agents, 8 core agents. |
| `analysis/semantic` | Independent engine | 20 rules for JS/TS, Python, Go, Dockerfile and `.env`, with flow tracking and secret detection by prefixes and entropy; sinks must start in code, not inside strings. |
| `analysis/callgraph` + Tree-sitter (MIT) | Independent engine | Function, call and import models; each sink is classified as reached by a request, by a function parameter, or by constants only. |
| `poc` (gate 4) | Isolated execution | eval, XSS and SQLi in JS; pickle, command injection, path traversal and SQLi in Python. yaml is honestly blocked when PyYAML is not available offline. |
| CodeQL (optional) | External tool | Runs only after the user acknowledges its licence (free for open-source code only); results are imported as SARIF and count as an independent engine. |
| semgrep (LGPL-2.1, optional) | External tool | 17 local rules in `catalog/semgrep/offline.yml`, offline, metrics off. |
| gitleaks (MIT, optional) | External tool | Secret detection with `--redact`, so the value never reaches the report. |
| osv-scanner (Apache-2.0, optional) | External tool | Dependency vulnerabilities for every ecosystem from the OSV database. |
| npm audit | External tool | npm advisories; classified as vulnerable dependencies, not "hardening". |
| Adversarial model verifier | Model | Tries to refute single-witness injection candidates in a fresh context that never sees the finder's explanation. |
| Model agents | Model | See only files of their language, run in parallel (`llmConcurrency` = 2). |
| `security-audit` skill | Methodology (MIT, Cloudflare) | Record and coverage schema validators; any invalid record marks the audit "incomplete". |
| `clean-code` skill | Methodology | Attached to the model agents' prompt. |
| Docker sandbox | Isolation | `--network none`, `--cap-drop ALL`, `--read-only`, `no-new-privileges`, memory and CPU limits, on a temporary copy of the project. |

External tools are optional: a missing tool shows as `unavailable` in scanner status and is never claimed to have run.

## Providers (live test, 2026-12-02)

`npm run providers:live` tests every available provider through the app's own code (no mocks): analyze, fix and verify roles, plus error handling.

| Provider | Model | Analyze | Fix | Verify |
|---|---|---|---|---|
| Claude Code CLI | sonnet | PASS | PASS | PASS |
| Codex CLI | gpt-6.1-sol | PASS | PASS | PASS |
| Gemini CLI | gemini-3.5-flash-lite | PASS | PASS | PASS |
| Antigravity CLI | gemini-4-hydrogen-high | PASS | PASS | PASS |
| Ollama | llama3.2:1b | PASS | PASS | FAIL (no verbatim quote, so its vote was correctly dropped) |
| API-key providers | n/a | NOT_TESTED | NOT_TESTED | NOT_TESTED |

- Ollama and local-server models are discovered from the server itself, Antigravity models from `agy models`; no assumed static lists.
- `gemini-2.5-pro` and `gemini-2.5-flash` were removed: the API answered that they are no longer available to new users.
- An unknown model (404) and a refused connection return an explicit error, not an empty result.

## Install

**From releases:** download the Windows installer from the [releases page](https://github.com/D0shi-Eng/Octopus/releases) and verify its hash:

```powershell
Get-FileHash .\Octopus-Setup-0.7.0.exe -Algorithm SHA256
```

Compare the result with `SHA256SUMS.txt` attached to the release. The installer is **not code-signed**, so Windows SmartScreen may warn.

**From source:**

```bash
git clone https://github.com/D0shi-Eng/Octopus.git
cd Octopus
npm ci
node node_modules/electron/install.js
npm run dev
```

Requirements: Node.js 22 or newer. Optional: Docker Desktop to run project tests in isolation; semgrep, gitleaks and osv-scanner on `PATH`.

## Usage

1. **Home**: pick a project folder or the built-in sample project.
2. **Start scan**: progress is shown per engine and agent.
3. **Report**: filter by severity, open a finding to see its verdict, engines, the four gates and the flow path.
4. **Export**: Markdown, HTML, PDF, SARIF or SBOM.
5. **Fix**: review safe patches, accept what you want, then "Verify" to rescan and run tests, or "Roll back".
6. **Chat**: ask about a specific finding; works locally without a model, or through the selected provider.

## Settings

| Setting | Default | Description |
|---|---|---|
| Provider and model | Local engine, no key | OpenAI, Anthropic, Gemini, OpenAI-compatible, or an official CLI session. Keys go through `safeStorage` and are never shown. |
| Model roles | Analyze · Fix · Verify | A different provider can be chosen per role. |
| Running project commands | **Isolated Docker container** | Or "do not run", or "on this machine" with an explicit warning that project code runs with your privileges. |
| Caps | 8 agents, 200k tokens, $2, 10 minutes | `maxAgents`, `maxTokens`, `maxCostUsd`, `maxDurationMs`, `llmConcurrency` and more. |

## Development and testing

```bash
npm test            # 294 unit, integration, security and performance tests
npx vitest run --config vitest.bench.config.ts bench/poc.live.ts   # live gate 4 in Docker with forging targets
npm run typecheck
npm run bench       # precision/recall + context efficiency
npm run build
npm run e2e         # drives the real Electron app; screenshots when OCTOPUS_E2E_OUTPUT is set
npm run dist:win    # NSIS installer
```

Adding an agent: edit `scripts/seeds` then `npm run catalog`. Language patterns live per language family in `scripts/seeds/language-regex.mjs`.

## Known limits

- **CodeQL was not run for real**: it is not installed here, and its licence does not allow free use on this private repository. The adapter and SARIF import are covered by unit tests only.
- Gate 4 covers JS/TS and Python and six classes. Go and other languages stay `not_run`. In Python each case runs in its own interpreter over a read-only copy; a malicious target can still fake its own result (not another case).
- CLIs: Claude Code runs with no tools, settings or MCP, and Codex with no shell or browser; Grok, Antigravity and Gemini run in an empty temp folder but keep their default tool permissions, which Octopus does not control.
- The call graph is approximate (no dynamic calls or reflection) and capped at 600 files / 400 KB.
- The semantic analyzer covers JS/TS, Python, Go, Dockerfile and `.env`. Other languages rely on patterns, semgrep, CodeQL and models.
- Documented debt: `skills/run-audit.ts` (a 129-line function). `renderer/state/store.tsx` was split into slices in 0.5.0.
- API-key providers (OpenAI, Anthropic, Gemini, DeepSeek, xAI, Qwen, Z.ai) were not tested live: no keys in the test environment. CLI tools (Claude Code, Codex, Gemini, Antigravity) and Ollama were tested live.
- The installer is **not code-signed** (no certificate).
- Passing tests do not mean the project is free of defects.

## Security and license

- Reporting vulnerabilities: [SECURITY.md](SECURITY.md). Contributing: [CONTRIBUTING.md](CONTRIBUTING.md). Changes: [CHANGELOG.md](CHANGELOG.md).
- License: [Apache License 2.0](LICENSE). Third-party components and their licenses: [NOTICE](NOTICE).
