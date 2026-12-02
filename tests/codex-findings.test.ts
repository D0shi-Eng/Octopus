/** اختبارات حدود الأمان لعيوب المراجعة المستقلة (Codex) — كل اختبار يثبّت سلوك الحد لا شكل الدالة. */
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { windowsScriptCandidates } from '../src/core/skills/safe-file'

describe('S01: helper script never resolves from the working directory', () => {
  it('only offers packaged resources and the code tree', () => {
    const cwd = process.cwd()
    const list = windowsScriptCandidates(path.join('C:', 'app', 'out', 'main'), path.join('C:', 'app', 'resources'))
    expect(list[0]).toBe(path.join('C:', 'app', 'resources', 'win-safe-file.ps1'))
    expect(list.some((item) => item === path.join(cwd, 'scripts', 'win-safe-file.ps1') && !item.startsWith(path.join('C:', 'app')))).toBe(false)
    expect(list.every((item) => item.startsWith(path.join('C:', 'app')) || item.startsWith(path.resolve('C:/')))).toBe(true)
  })
})

describe('S03: model output cannot impersonate a trusted engine', () => {
  it('namespaces rule IDs, keeps the model engine, and rejects unknown files', async () => {
    const { findingsFromText } = await import('../src/core/agents/parse-findings')
    const { engineOf } = await import('../src/core/verify/classify')
    const { verifyFindings } = await import('../src/core/verify/pipeline')
    const raw = JSON.stringify({ findings: [
      { ruleId: 'npm-audit', severity: 'high', title: 't', explanation: 'e', suggestion: 's', file: 'package.json', line: 1 },
      { ruleId: 'sem.js.eval', severity: 'high', title: 't', explanation: 'e', suggestion: 's', file: 'ghost.js', line: 1 }
    ] })
    const found = findingsFromText('agent', raw, new Set(['package.json']))
    expect(found).toHaveLength(1)
    expect(found[0].ruleId).toBe('model.npm-audit')
    expect(engineOf(found[0])).toBe('model')
    const out = verifyFindings({ findings: found, semantic: [], texts: new Map([['package.json', '{"name":"x"}']]) })
    expect(out.kept.concat(out.rejected).every((f) => f.verification?.verdict !== 'confirmed')).toBe(true)
  })
})

describe('F01: applying fixes never overwrites external edits', () => {
  it('stops with a conflict when a snapshotted file changed outside Octopus', async () => {
    const { mkdtemp, writeFile, readFile, rm } = await import('node:fs/promises')
    const { tmpdir } = await import('node:os')
    const { saveSnapshot, restoreSnapshot, recordWritten, SnapshotConflictError } = await import('../src/core/fix/snapshot')
    const root = await mkdtemp(path.join(tmpdir(), 'oct-f01-'))
    try {
      await writeFile(path.join(root, 'a.js'), 'original\n')
      await saveSnapshot(root, 'r1', ['a.js'])
      await writeFile(path.join(root, 'a.js'), 'octopus wrote\n')
      await recordWritten(root, 'r1', 'a.js', 'octopus wrote\n')
      await restoreSnapshot(root, 'r1')
      expect(await readFile(path.join(root, 'a.js'), 'utf8')).toBe('original\n')
      await writeFile(path.join(root, 'a.js'), 'user edit\n')
      await expect(restoreSnapshot(root, 'r1')).rejects.toBeInstanceOf(SnapshotConflictError)
      expect(await readFile(path.join(root, 'a.js'), 'utf8')).toBe('user edit\n')
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})

describe('V02: fix verification keeps findings it did not recheck', () => {
  it('keeps semantic/model/dependency findings marked not-rechecked and replaces catalog ones', async () => {
    const { reportAfterFixVerify } = await import('../src/core/report/refresh')
    const base = { severity: 'high' as const, title: 't', explanation: 'e', suggestion: 's', confidence: 'low' as const }
    const report = { findings: [
      { ...base, id: 'f_1', agentId: 'lang.js', ruleId: 'js-eval', fingerprint: 'cat1', file: 'a.js', line: 1 },
      { ...base, id: 's_1', agentId: 'semantic-analyzer', ruleId: 'sem.js.path-var', fingerprint: 'sem1', file: 'b.js', line: 2 },
      { ...base, id: 'o_1', agentId: 'osv', ruleId: 'osv-GHSA-x', fingerprint: 'dep1', file: 'package.json' }
    ], coverage: { catalogSize: 1, agentsSelected: 1, agentsRan: 1, agentsSkippedNoLlm: [], filesSeen: 2, filesRead: 2, truncated: false, binaries: 0, dependencyFiles: 0, ignored: [] } } as unknown as Parameters<typeof reportAfterFixVerify>[0]
    const after = reportAfterFixVerify(report, [])
    expect(after.findings.map((f) => f.fingerprint).sort()).toEqual(['dep1', 'sem1'])
    expect(after.findings.every((f) => f.recheck === 'not-rechecked')).toBe(true)
  })
})

describe('S02: the fix session only uses the trusted main-process report', () => {
  it('ignores injected findings, patches and roots from the renderer', async () => {
    const { narrowTrustedReport } = await import('../src/core/report/refresh')
    const trusted = { root: '/p', findings: [{ id: 'f_1', fingerprint: 'fp1', safePatch: { file: 'a.js', kind: 'replace-span', search: 'x', replace: 'y' } }, { id: 'f_2', fingerprint: 'fp2' }] }
    const forged = { root: '/etc', findings: [{ id: 'evil', fingerprint: 'fp1', safePatch: { file: '../../x', kind: 'replace-span', search: '', replace: 'pwn' } }, { id: 'new', fingerprint: 'forged' }] }
    const out = narrowTrustedReport(trusted as never, forged)
    expect(out.root).toBe('/p')
    expect(out.findings).toHaveLength(1)
    expect(out.findings[0]).toBe(trusted.findings[0])
  })
})

describe('S05: size limits are enforced before reading', () => {
  it('names an oversized text file as unreadable without loading it', async () => {
    const { coverInventory, TEXT_FILE_CAP_BYTES } = await import('../src/core/scanners/cover')
    const entry = { path: 'huge.js', absPath: path.join('Z:', 'missing', 'huge.js'), size: TEXT_FILE_CAP_BYTES + 1, language: 'javascript', sensitive: false, kind: 'text' as const, zone: 'project' as const }
    const result = await coverInventory([entry], 'en', () => false)
    expect(result.texts.size).toBe(0)
    expect(result.files[0]).toMatchObject({ path: 'huge.js', mode: 'unreadable', bytesScanned: 0 })
    expect(result.files[0].reasonEn).toContain('size cap')
  })
})

describe('P02 and S11: path identity and IPC sender', () => {
  it('keeps case-distinct project state on Linux but merges it on Windows', async () => {
    const { projectStateDir } = await import('../src/core/state/paths')
    expect(projectStateDir('/srv/Repo', '/state', 'darwin')).not.toBe(projectStateDir('/srv/repo', '/state', 'darwin'))
    expect(projectStateDir('/srv/Repo', '/state', 'linux')).not.toBe(projectStateDir('/srv/repo', '/state', 'linux'))
    expect(projectStateDir('/srv/Repo', '/state', 'win32')).toBe(projectStateDir('/srv/repo', '/state', 'win32'))
  })

  it('accepts only the renderer file the app loaded', async () => {
    const { isTrustedSender } = await import('../src/shared/ipc-sender')
    const app = 'file:///C:/Program%20Files/Octopus/resources/app.asar/out/renderer/index.html'
    expect(isTrustedSender(app, undefined, app)).toBe(true)
    expect(isTrustedSender('file:///C:/Users/x/Downloads/evil/renderer/index.html', undefined, app)).toBe(false)
  })
})

describe('A02: one session predicate for detection and resolution', () => {
  it('treats a configured Gemini CLI as a usable session', async () => {
    const { specByProviderId, usableAsSession } = await import('../src/core/cli/specs')
    expect(usableAsSession(specByProviderId('cli:gemini')!)).toBe(true)
  })
})

describe('V05: external reports are kept from the start and truncation is declared', () => {
  it('keeps the head of a report and flags overflow', async () => {
    const { spawnCaptured } = await import('../src/core/tools/spawn-file')
    const script = 'process.stdout.write("{" + "x".repeat(50000) + "}")'
    const whole = await spawnCaptured(process.execPath, ['-e', script], { timeoutMs: 20_000, reportBytes: 100_000 })
    expect(whole.stdout.startsWith('{')).toBe(true)
    expect(whole.stdout.length).toBe(50_002)
    expect(whole.stdoutTruncated).toBe(false)
    const cut = await spawnCaptured(process.execPath, ['-e', script], { timeoutMs: 20_000, reportBytes: 1_000 })
    expect(cut.stdoutTruncated).toBe(true)
  })
})

describe('S06: cancellation reaches running work', () => {
  it('kills a running subprocess when the signal aborts', async () => {
    const { spawnCaptured } = await import('../src/core/tools/spawn-file')
    const controller = new AbortController()
    const started = Date.now()
    setTimeout(() => controller.abort(), 300)
    const result = await spawnCaptured(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { timeoutMs: 60_000, signal: controller.signal })
    expect(result.timedOut).toBe(true)
    expect(Date.now() - started).toBeLessThan(10_000)
  })
})
