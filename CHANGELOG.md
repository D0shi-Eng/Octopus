# Changelog

Notable changes. Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow [SemVer](https://semver.org/).

## [0.7.0] - 2026-12-03

Closes the 0.6.0 limits: objects across files, dependency injection, callbacks, class-field conditions and imported helpers. Every number below is measured on the same machine against 0.6.0 (`e0869b0`).

### Added
- **Class-field and module constants in path conditions** (`analysis/field-constants`): Java `private`/`final` fields and Python/JS module constants written only at their declaration, and non-overridable zero-argument methods returning a constant (`private boolean returnsTrue()`). Any other write (`this.x =`, `>>>=`, tuple targets, `global`, imports, `def`/`class` with the same name), a parameter with that name, or a Java file with more than one class voids the inference.
- **Constant-only witness for flow-required rules**: a Java `exec`/SQL sink fed only literals now emits a rejection-only witness (`witnessOnly`), so another engine's claim on it is rejected with evidence. It never becomes a finding of its own and never counts as a corroborating engine. The proof must hold for every sink match on the line.
- **Calls through objects** (`analysis/receiver-types`, `callgraph`): `this.m()`/`self.m()`, constructor-injected and typed receivers (`constructor(private repo: Repo)`, `Repo repo;`, `self.repo = Repo()`), resolved through the type's import binding, and an interface with exactly one implementation. Aliased or default imports, two implementations, or an untyped parameter stay unresolved.
- **Callbacks**: `run(data, handler)` where `run(v, fn)` calls `fn(v)` becomes an edge at that call site, with that call's own arguments.
- **Call-site constants**: an argument that is a local proven constant at the call site counts as constant (Juliet `goodG2BSink(data)` pattern).
- **Helpers imported by name** (`from pkg.helpers import clean`, `import { clean } from './helpers'`) are summarised from their module, resolved by full module path. Packages, `..` paths, rebinding in either file and duplicate imports stay unresolved.

### Fixed
- Java `method_invocation` lost its receiver in the syntax model (`obj.m` was recorded as `m`).

### Review
- Three independent Codex reviews: R1–R10, S1–S12 and a final T1–T5 (27 defects, all soundness or scaling: overridable methods, shadowing, rebinding, scope leaks, merged callback summaries, aliased types, quadratic lookups). All fixed; each has a regression test built from the reviewer's example (`tests/closure-070.test.ts`, 49 tests).
- A regression the Juliet measurement caught after the S1 fix (rebuilding the sink pattern dropped its `i` flag, so literal multi-keyword SQL lost its proof; SQL FP 1344 → 2144) was fixed with a test before release.

### Measured (0.6.0 → 0.7.0, same machine)
- **Sealed blind6** (built by Codex without access to Octopus, 6 apps, 18 vulnerabilities, at least half crossing files or objects; measured once per version): claims P 0.667 → **0.706**, R 0.667 → 0.667; confirmed 1.000 / 0.111 → 1.000 / 0.111. A small gain; the code later changed only by the Juliet regression fix, and a post-hoc run (not blind) gives the same numbers.
- **Juliet Java 1.3** (7 CWE classes): claims FPR 0.319 → **0.284** (FP 2337 → 2080; command injection 432 → 230), TPR unchanged 0.337; confirmed unchanged.
- OWASP BenchmarkJava and BenchmarkPython: unchanged. Reference corpus and regression set: unchanged (confirmed 1.000 / 0.905 and 1.000 / 1.000).

## [0.6.0] - 2026-12-03

Semantic analysis now understands constant conditions, containers and calls between functions and files. Every number below is measured on the same machine against 0.5.0 (`ea03c3a`).

### Added
- **Path sensitivity** (`analysis/branches`): conditions built from literals and single-write integer locals are evaluated (language-aware division, no `eval`). Dead branches carry nothing and a sink inside one is rejected with evidence; definite branches kill taint. Nesting comes from braces, not indentation. One-line `if (x) a = b; else …` statements are tracked.
- **Containers** (`analysis/container-model`): element- and key-precise lists and maps (literal indices, composite keys such as ConfigParser `set(section, key, value)`), per-language removal semantics, aliases, and conservative blurring for operations outside the container's own block. Ambiguous verbs (`update`, `set`, `write`) only taint known containers, so `MessageDigest.update` no longer carries input.
- **Function summaries** (`analysis/summaries`, `analysis/project-index`): a call carries only the parameters its returns carry after the class sanitizer — same file, and `Module.fn(x)` across files (Java class, Python module, CommonJS exports). Overloads, duplicate module names, recursion, unknown return syntax and functions that read a source themselves stay unknown (call kept).
- **Response type** (`analysis/response-type`): XSS sinks are suppressed only when a non-HTML `Content-Type` is set on the same response, in a block still open at the sink.
- New sinks: `execSync(var)` bound to `child_process`, Express `send(var)`, `unserialize`, Go `fmt.Fprint(w, var)`, Python `Response(…, mimetype="text/html")`.
- Verification: a catalog witness on a step line of a semantic flow (SQL concatenation) joins the sink's finding, so one vulnerability stays one confirmed finding.

### Fixed
- JS `if (x) {` / `for (…) {` were taken as function heads, cutting flows inside blocks.
- Java assignments with spaces in generics (`Map<String, String> m = …`) were not parsed.
- Every semantic rule must map to a vulnerability class (test); five new rules had scored as unknown.

### Review
- Two independent Codex reviews of this work: 12 false-negative risks in the first (all fixed with tests), and a final review of the cross-file additions (3 issues: unbound module names, an HTML override in a closed branch, merging distinct sinks — all fixed with tests).

### Measured (0.5.0 → 0.6.0, same machine)
- **Sealed blind5** (built by Codex, 24 vulnerabilities, measured once per version before any change was made for it): claims P 0.583 → 0.529, R 0.583 → **0.750**; confirmed P 1.000 → 1.000, R 0.250 → 0.208. Mixed: more found, more false positives, one confirmation lost. After analysing its misses (now a dev set): claims 17 TP / 9 FP / 7 FN vs 14 / 10 / 10, confirmed 6 = 6.
- Dev sets: blind4 claims 20 / 18 / 10 → **30 / 13 / 0**; blind2 22 / 17 / 0 → 22 / 15 / 0 and confirmed 10 → 11; blind3 claims FP 3 → 2.
- OWASP BenchmarkJava: claims TPR 0.593 → **0.741**, FPR 0.489 → **0.297** (Youden 0.105 → **0.444**); confirmed FPR 0.030 → 0.004.
- OWASP BenchmarkPython: confirmed Youden 0.138 → **0.191** (FPR 0.090 → 0.075); claims FPR 0.611 → 0.609.
- Reference corpora and Juliet Java: unchanged. Real project (POLARIS, not modified): one more claim (a build-script parameter reaching a file path, visible after the function-head fix), same scan time (~350 s).

### Known limitations
- Cross-file summaries resolve only direct `Module.fn` calls by file name; instance methods on objects from other files, dependency injection and callbacks are not followed.
- Juliet's constant conditions use class fields and helper calls (`IO.staticReturnsTrue()`), which are not evaluated.
- Confirmation still needs two engines or an execution proof; most blind-set vulnerabilities stay "needs validation".

## [0.5.0] - 2026-12-03

Closes the 0.4.0 known limitations that had a root-cause fix, after one more independent Codex review. Every before/after number was measured on the same machine against 0.4.0 (`3606bf4`).

### Security
- **Python proofs are process-isolated.** Each case runs in its own `python -I` interpreter; the parent alone holds the run key and the result stream. Shell and deserialization side effects are judged by the parent through a per-case random marker. A target scanning memory for the emitter can no longer forge another case (test was RED before).
- **Proof workspace is read-only** inside the container, and the parent kills stray processes after each case. A target could previously rewrite another case's file and turn its result into a forged `pass` (found by Codex, proven RED live in Docker).
- **Vendor CLI sessions never run in the project folder** (S08). Every CLI runs in an empty temporary folder that is deleted afterwards (previously only Gemini). Claude Code runs with `--tools ""`, `--setting-sources ""` and `--strict-mcp-config` (verified live: no CLAUDE.md, profile or MCP reach it); Codex runs with shell, apps, browser and computer use disabled (verified live).
- **Fix writes are conditional, not only atomic** (F01). The original is moved aside, checked, and the target is created exclusively; a concurrent save is either kept in place or preserved as a conflict copy, never silently overwritten. Octopus's own writes to one path are serialized in-process (a 300-iteration race test found two concurrent writers could both report a conflict).

### Added
- `analysis/constant-proof`: a sink is rejected with evidence when every variable in its expression is a single top-level local, not a parameter, whose every write in the whole function is a literal. Calls, member access, compound/annotated/multi-line assignments, address escapes, loops, unpacking, shadowing and `self`/`this` cancel the proof (24 tests, 22 adversarial).
- `bench/poc.live.ts`: live gate 4 run in Docker with forging and overwriting targets.

### Changed
- `renderer/state/store.tsx` (309 lines) split into settings, fix and chat slices around a shared session context; the store interface is unchanged. A failed fix start from a previous project no longer overwrites the current view.
- Removed 8 unused UI dependencies.
- Model role consultation sends the fix title and diff (fenced as untrusted data) instead of a bare file:fingerprint, states that the role has no tools, and drops answers that imitate a tool call. Found live: with tools disabled, Claude Code answered the fix role with a text `<invoke name="Read">` because it had relied on reading the project folder.

### Measured (same machine, 0.4.0 → 0.5.0)
- Juliet Java 1.3: claims FPR 0.431 → **0.319**, TPR 0.337 → 0.337; Youden −0.094 → +0.017. Confirmed tier unchanged (TPR 0.007 / FPR 0.003).
- OWASP BenchmarkJava 1.2 and BenchmarkPython: unchanged (Java claims Youden 0.105; Python confirmed Youden 0.138). An early version of the proof lost 7 true SQLi cases on multi-line assignments; fixed and re-measured.
- Reference corpus and `corpus-blind`: unchanged.
- New sealed holdout `blind4` (built by Codex without access to Octopus, 30 vulnerabilities, never read): 0.4.0 and 0.5.0 identical — claims P 0.526 / R 0.667, confirmed P 0.750 / R 0.200.
- Real project (POLARIS, 7 200 findings, not modified): the only change is 2 `innerHTML` assignments of a literal, now rejected (verified correct). Scan time unchanged (~350 s).

### Known limitations
- Blind recall stays low: flows through helper functions, object fields and collections across files are the main misses. Not addressed in this release.
- A malicious Python target can still fake the result of its own proof case (not another case).
- Grok, Antigravity and Gemini CLIs keep their default tool permissions inside the empty folder; Octopus cannot disable them.

## [0.4.0] - 2026-12-03

Engineering acceptance release: two independent Codex reviews of the whole project, recall root causes, OWASP Benchmark (Python and Java) and Juliet Java 1.3 measurements, and a sealed holdout measured once.

### Security
- PoC records must follow a strict sequence (begin → one result → done covering every requested case); duplicate, out-of-order or incomplete records block every case. The random key lives in closures, not in module globals (S04, N10).
- The Windows helper script resolves only from packaged resources and the code tree, never the working directory (S01). Model rule IDs are namespaced `model.*`, cannot impersonate engines, and must cite a file in the project (S03).
- Fix sessions use the report held by the main process; the renderer can only narrow it (S02). Fix snapshots record content hashes and stop on external edits (F01).
- Size caps are enforced in the shared reading primitive (8 MB per text file, 512 MB per run, 50 000 inventory entries), so no consumer rereads an excluded file (S05).
- One cancellation/deadline signal reaches model requests, CLI subprocesses and retry waits; Retry-After is bounded (S06). Timed-out sandbox containers are removed by name (S09).
- Model search requests are literal text (linear time), not regular expressions (S07). IPC senders must be the exact renderer file the app loaded (S11).
- Fake fence markers inside repository text are neutralized; a system-level test runs a fully compromised model against the boundaries (no hidden deterministic findings, no forged engines, no patches, no writes, no reads outside the root).
- CI pins actions by commit SHA and semgrep by version, and audits the full toolchain including Electron (R01).

### Fixed
- "Safe" patches: eval patches now throw explicitly instead of returning `undefined`; the SQL placeholder patch (unbound `?`) is retired; Python secret patches add `import os` after the docstring and `__future__` imports (F02).
- Findings not rechecked after a fix, or in files the rescan could not read, stay visible as "not rechecked" (V02).
- External tool reports are read from the start with an explicit cap; truncated reports fail loudly and capped result lists say "partial: N of M" (V05).
- Exports keep the verdict, all four gates and each flow step's own file in Markdown, HTML, PDF, SARIF and audit records; audit records describe the PoC that actually ran (V07).
- Semantic finding IDs use SHA-256 (V06). Gemini CLI detection and provider resolution share one eligibility predicate (A02). Late scan, chat and fix results cannot overwrite another project (A03). Project state keeps path case outside Windows (P02).

### Analysis (recall without sacrificing precision)
- Numeric conversion, class-specific sanitizers (known identities only), compound assignment, self-dependent reassignment, branch-aware kills and lookups with tainted defaults in the taint tracker.
- Cross-file template flows (Jinja/EJS/Handlebars raw output), Flask return HTML, JS HTML templates, `new Function`, promisified `exec`, path joins in JS/Python/Go, SQL sinks gated by a database receiver.
- New Java family: Servlet sources to JDBC, Runtime/ProcessBuilder, java.io and response-writer sinks.
- Functions passed as callbacks or exported through `module.exports = { … }` count as entry points.
- Class-aware one-to-one benchmark scoring; unknown classes no longer match any label (B01).

### Measured (class-aware, see bench/results)
- Reference corpus: confirmed P 1.000 / R 0.905; claims P 0.955 / R 1.000.
- Sealed holdout v2 (never read, measured once after all changes): confirmed P 1.000 / R 0.500 (was 0.909 / 0.417); claims P 0.850 / R 0.708 (was 0.813 / 0.542).
- OWASP BenchmarkPython: confirmed Youden 0.138 on covered classes (was 0.065). BenchmarkJava 1.2: claims Youden 0.050 (was 0.000).
- Juliet Java 1.3 (7 CWEs, 7 357 single-file cases): confirmed TPR 0.007 / FPR 0.003; claims TPR 0.337 / FPR 0.431. Not discriminative at the claims tier: analysis is intra-procedural and not path-sensitive.

### Known limitations
- Python PoC targets run in the same interpreter as the harness; a target built to tamper with the harness can still alter its own result (it cannot remove a finding, only block or fake its own confirmation).
- Fix writes and snapshot restores are compare-then-write; a concurrent editor save in that window can be overwritten (F01). Project reads use path re-resolution, not handle-relative opens (S10).
- Vendor CLI sessions run with the vendor's own tool permissions; Octopus cannot enforce read-only behaviour there (S08). The non-Windows safe-file helper relies on `/proc/self/fd` and is untested on macOS (P01).
- Rejection of sinks reached only by constants stays a rejection (visible in the rejected list), not "needs validation" (V03). Nested object template bindings are not traced (N06).
- Path-sensitive guards and data carried through config/collection objects are the main false-positive sources on OWASP and Juliet.

## [0.3.1] - 2026-12-02

### Security
- Repository content sent to analysis models is fenced with a per-message random key and marked as untrusted data; tool results carry the same marking. A file can no longer close the fence and pose as instructions (audit item §4-P2).

### Added
- Baseline against the previous run of the same project: each finding is `new` or `unchanged`, the report counts findings that disappeared, and SARIF carries `baselineState`. Findings the user dismissed are exported as SARIF `suppressions` (audit item §6.5).
- Anthropic requests mark the system prompt with `cache_control` (audit item P1-4). Not tested live: no API key.

## [0.3.0] - 2026-12-02

### Security
- **cmd.exe argument injection (confirmed, fixed).** On Windows, npm-installed CLIs are `.cmd` shims; a prompt containing `" & … & "` ran an extra command and `%VAR%` was expanded. Shims are now resolved to `node <script>` so cmd.exe is never involved; an unresolvable shim refuses unsafe arguments.
- **Gate 4 hardening after an independent Codex review (7 findings, all fixed):** symlinks are not copied into the proof workspace and the harness is created with `wx`; proof results need a per-run random key removed from the environment before target code loads, only requested case keys are accepted, and conflicting records are blocked; timed-out containers are force-removed by name; Python SQLi proof no longer passes on bound parameters; a proof that ran and did not reproduce now blocks confirmation; Tree-sitter trees are freed after each parse; sinks with literal arguments (Go `exec.Command("sh","-c",…)`) are detected again.
- Gemini CLI runs in an empty temporary folder with `--skip-trust`, so no settings or extensions from the scanned project are loaded.
- Build toolchain advisories: `tar` (high) and `minimatch` (moderate) fixed with scoped overrides; `npm audit` reports 0.

### Added
- Gate 4 execution proofs in Docker (no network, no capabilities, read-only): eval, XSS and SQLi for JS; pickle, command injection, path traversal and SQLi for Python.
- Tree-sitter syntax models (11 grammars) and a cross-file call graph with per-parameter summaries; each sink is classified as reached by a request, a parameter, or constants only.
- Structural detectors: god files, long functions, dead exports, phantom functions, broken imports, unwired IPC channels and import cycles, reported with the `structural` verdict.
- Optional CodeQL adapter behind an explicit licence acknowledgement, and a generic SARIF 2.1.0 importer; CodeQL rule ids map to vulnerability classes as an independent engine.
- Independent blind corpus `bench/corpus-blind` built by Codex CLI (14 vulnerabilities, 22 decoys) and `npm run providers:live` for real provider tests.
- Semantic rules: HTML template responses (`res.send`), `pathlib` path joins, Go `os.ReadFile(filepath.Join…)` and `fmt.Fprintf` HTML.
- Dynamic model discovery for Ollama, local OpenAI-compatible servers and Antigravity (`agy models`).

### Changed
- `scan.ts` and the IPC registry were split into phases and per-domain handlers (no god files).
- Findings in an unexported function whose callers all pass constants are rejected with that evidence.
- Generated folders (`out`, `dist`, `release`, `coverage`, `__pycache__`, …) and minified bundles are skipped: self-scan time 66 s → 12–15 s.
- Sinks are matched only when they start in code, not inside string literals.
- Gemini CLI is selectable when an auth type is saved in `~/.gemini/settings.json` (only that key is read, never token files).

### Fixed
- Antigravity CLI failed every request: the prompt did not follow `--print`.
- CLIs installed through npm failed with `ENOENT` on Windows because the extensionless shell script was picked instead of `.cmd`.
- A provider error (404, refused connection) threw instead of returning an error result; `provider:test` reported success on an error.
- gitleaks and osv-scanner reports are read from files (stderr logs corrupted JSON; osv output was truncated at 8 KB).
- `memory:layers` read audit records from the old in-repository path.

### Removed
- `gemini-2.5-pro` and `gemini-2.5-flash` (no longer available to new users) and the static Ollama model list.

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
