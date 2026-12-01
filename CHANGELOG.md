# Changelog

Notable changes. Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow [SemVer](https://semver.org/).

## [0.2.0] - 2026-12-01

### Security
- **Circular confirmation removed.** A finding was marked `confirmed` when the same regex matched the same line a second time, and the record claimed a "different checker" had reviewed it. Confirmation now requires two independent engines and evidence that fits the type (traced flow for injection classes, literal value for configuration and secret classes).
- **Project commands are sandboxed by default.** `npm test`, `pytest`, `go test` and `cargo test` of the scanned project used to run on the host. They now run in Docker with no network and no capabilities, on a temporary copy. Host execution requires an explicit setting with a warning.
- **Nothing is written into the scanned repository.** Memory, snapshots and audit records moved to the app's user-data folder; a memory file planted inside a repository is ignored.
- Build toolchain: `cross-spawn` critical advisory GHSA-ghv9-86vm-4v8m fixed (7.0.6 → 7.1.2).

### Added
- Four verification gates (`src/core/verify`): source, flow, independent corroboration, execution (reported as `not_run`).
- Semantic analyzer with comment-aware lexing and intra-function taint tracking for JS/TS, Python, Go, Dockerfile and `.env` (`src/core/analysis`).
- Adversarial model verifier whose vote counts only with a verbatim quote of the cited line.
- SARIF 2.1.0 export with verdicts, engines and code flows; CycloneDX 1.5 SBOM from lockfiles.
- Optional gitleaks (redacted output) and osv-scanner adapters; external scanners run in parallel.
- 17 validated local semgrep rules (previously 3).
- Report screen shows verdict, engines, gates and flow per finding; a setting for where project commands run.
- Labeled benchmark (`npm run bench`) with acceptance thresholds, and a context-size benchmark.

### Changed
- Language agents use patterns specific to each language family; 217 language agents without a fitting pattern are checklist-only (previously 8 generic regexes were copied into 40 languages each).
- Model agents see only files that match their globs and run in parallel (`llmConcurrency`, default 2): −70.7% context characters in the measured multi-language scan.
- npm audit results are vulnerable-dependency findings, not "hardening" notes.

### Fixed
- semgrep never ran: the adapter passed a non-existent `--offline` flag.
- npm audit in a project without its own lockfile climbed to a parent folder and reported that folder's advisories.
- Windows Defender output "found no threats" was reported as a detection in every project.

### Removed
- The six `audit.*` catalog agents: they were never executed, only named in records.
- Dead code: `skills/verdicts.ts`, `fileBrief`, `SEVERITY_RANK`, and the model-facing audit tools.

## [0.1.3] - 2026-11-20
- Explicit fix state machine, chat lock, E2E alignment (internal release).
