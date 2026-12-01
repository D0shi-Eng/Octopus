<p align="center"><img src="docs/assets/cover.png" alt="Octopus — evidence-based audit desk" width="100%"></p>

<p align="center">
  <a href="README.md"><img alt="العربية" src="https://img.shields.io/badge/اللغة-العربية-314037?style=for-the-badge"></a>
  <a href="README.en.md"><img alt="English" src="https://img.shields.io/badge/Language-English-ef6d4a?style=for-the-badge"></a>
</p>

<p align="center">
  <img alt="License" src="https://img.shields.io/badge/license-Apache--2.0-8fbfa2">
  <img alt="Version" src="https://img.shields.io/badge/version-0.2.0-e4c27a">
  <img alt="Platform" src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-8eb4c4">
  <img alt="SARIF" src="https://img.shields.io/badge/SARIF-2.1.0-93a89c">
  <img alt="SBOM" src="https://img.shields.io/badge/SBOM-CycloneDX%201.5-93a89c">
</p>

# Octopus

A desktop app that reviews code written by AI or by developers **with evidence, not impressions**. It collects claims from several independent engines, runs them through four verification gates, and only calls a finding "confirmed" when at least two independent engines agree and the evidence fits the finding's type: a traced flow from an untrusted source for injection classes, or the literal value in source for configuration and secret classes.

<p align="center"><img src="docs/assets/screenshots/e2e-report-gates.png" alt="Report screen with the four gates" width="90%"></p>

## Contents

- [What it does](#what-it-does)
- [Measured results](#measured-results)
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

## Measured results

Real measurement on a hand-labeled corpus in this repository (`bench/corpus`, `bench/labels.json`): three vulnerable projects in JavaScript, Python and Go, and two clean projects. Command: `npm run bench`.

| Metric | Before 0.2.0 | After 0.2.0 |
|---|---|---|
| Precision of "confirmed" findings | 0.875 (one confirmed false positive: `eval(` inside a comment) | **1.000** |
| Recall of "confirmed" findings | 0.368 | **0.842** |
| Precision of vulnerability claims (hardening notes excluded) | 0.875 | **1.000** |
| Recall of vulnerability claims | 0.737 | **0.842** |
| Confirmed false positives on the two clean projects | 1 | **0** |
| Context sent to the model in a multi-language scan | 665,955 chars / 151 calls | **194,841 chars / 50 calls (−70.7%)** |
| Largest duplication of one pattern across language agents | 40 agents | 10 (the genuinely generic `SELECT *` pattern) |

> The corpus is small (19 labeled vulnerabilities). The numbers measure behavior on known cases and do not promise the same accuracy on every project. Raw data in `bench/results/`.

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
    Sem["analysis/semantic<br/>+ taint"]
    Ext["scanners: semgrep · gitleaks<br/>osv-scanner · npm audit · AV"]
    LLM["agents/llm-runner<br/>(optional)"]
  end
  Scan --> Detect
  Detect --> Verify["verify/pipeline<br/>4 gates"]
  MV["verify/model-verifier<br/>adversarial"] -.-> Verify
  Verify --> Audit["skills/run-audit<br/>records + schema validators"]
  Verify --> Out["report: md · html · pdf · SARIF · SBOM"]
  FixS --> Sandbox["sandbox/docker<br/>no network · no capabilities"]
  Scan --> State[("state/paths<br/>userData/projects/&lt;hash&gt;")]
  FixS --> State
```

| Layer | Path | Responsibility |
|---|---|---|
| Domain | `src/core/domain` | Finding, verification, report and limit types. No I/O. |
| Analysis | `src/core/analysis` | Comment-stripping lexer, intra-function taint tracking, semantic analyzer independent of the catalog. |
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
  G1 -- yes --> G2{"2 · Flow<br/>untrusted source → sink"}
  G2 --> G3{"3 · Two independent engines"}
  G3 --> G4{"4 · Sandboxed execution"}
  G4 --> V[Verdict]
  V --> Rep[Report + SARIF]
  Rep --> Fx[Safe patches you accept]
  Fx --> T[Project tests in Docker]
  T --> RS[Rescan and compare]
```

| Verdict | Condition |
|---|---|
| **Rejected** | Gate 1 failed: missing line, comment/blank line, or class does not apply to the file type. Shown separately, not counted. |
| **Confirmed** | Gate 1 passed, not a test path, at least two independent engines, and (literal class **or** traced flow). |
| **Needs validation** | Everything else: one engine only, no traced flow, a test path, or a class without a verification model. |
| **Hardening** | Project-level notes (no tests, unpinned dependencies…). Not vulnerabilities. |
| **Vulnerable dependency** | Confirmed when an installed version matches an advisory from an authoritative database (npm audit / OSV). Reachability is not analyzed and is stated as such. |

**Anti-hallucination rules:**
- A model verifier vote is accepted only if it quotes the sink line **verbatim** from the file near the cited line; otherwise it is dropped and counted.
- A model vote never counts as the second witness when the other witness is also a model.
- Model findings must name a file from the inventory, have secrets redacted, and always carry low confidence.
- Gate 4 (execution proof) is reported on every finding as `not_run`; no execution is claimed that did not happen.

## Engines, tools, agents and skills

| Component | Kind | What it actually does |
|---|---|---|
| Agent catalog (524) | Deterministic + model checklists | 103 language agents with family-specific patterns, 217 checklist-only language agents for the model, 108 framework agents, 88 security-topic agents, 8 core agents. |
| `analysis/semantic` | Independent engine | 16 rules for JS/TS, Python, Go, Dockerfile and `.env`, with intra-function flow tracking and secret detection by known prefixes and entropy. |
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

## Install

**From releases:** download the Windows installer from the [releases page](https://github.com/D0shi-Eng/Octopus/releases) and verify its hash:

```powershell
Get-FileHash .\Octopus-Setup-0.2.0.exe -Algorithm SHA256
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
npm test            # 116 unit, integration, security and performance tests
npm run typecheck
npm run bench       # precision/recall + context efficiency
npm run build
npm run e2e         # drives the real Electron app; screenshots when OCTOPUS_E2E_OUTPUT is set
npm run dist:win    # NSIS installer
```

Adding an agent: edit `scripts/seeds` then `npm run catalog`. Language patterns live per language family in `scripts/seeds/language-regex.mjs`.

## Known limits

- **Gate 4 (PoC execution proof) is not implemented yet**: every "confirmed" verdict today is static analysis with two witnesses, and says so.
- Flow tracking is **intra-function** and approximate; no cross-file call graph or syntax tree yet (Tree-sitter/CodeQL are planned).
- The semantic analyzer covers JS/TS, Python, Go, Dockerfile and `.env`. Other languages rely on patterns, semgrep and the model.
- The container has no network, so tests that need to download dependencies fail inside it and their output is shown as is.
- 6 moderate `npm audit` warnings remain in the build toolchain (`minimatch` under `electron-builder`), not in the shipped app; fixing them requires downgrading `electron-builder` by a major version.
- The installer is not code-signed.
- Passing the tests that ran does not mean the project is free of defects.

## Security and license

- Reporting vulnerabilities: [SECURITY.md](SECURITY.md). Contributing: [CONTRIBUTING.md](CONTRIBUTING.md). Changes: [CHANGELOG.md](CHANGELOG.md).
- License: [Apache License 2.0](LICENSE). Third-party components and their licenses: [NOTICE](NOTICE).
