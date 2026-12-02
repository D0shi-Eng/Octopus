import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { pyHarness } from '../src/core/poc/harness-py'
import { parsePocOutput } from '../src/core/poc/runner'
import type { PocCase } from '../src/core/poc/types'

// يشغّل حزمة إثبات Python على المضيف (بدون Docker) لاختبار العزل ومنع التزوير فعلياً.
const python = ['python3', 'python', 'py'].find((bin) => spawnSync(bin, ['-c', 'import sys; print(sys.version_info[0])']).stdout?.toString().trim() === '3')

const dirs: string[] = []
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }) })

function run(files: Record<string, string>, cases: PocCase[]) {
  const root = mkdtempSync(path.join(tmpdir(), 'octopus-pyiso-'))
  dirs.push(root)
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(root, name), text)
  mkdirSync(path.join(root, '.octopus-poc'))
  const script = path.join(root, '.octopus-poc', 'harness.py')
  writeFileSync(script, pyHarness(cases, { root }))
  const nonce = 'n'.repeat(32)
  const result = spawnSync(python!, [script], { env: { ...process.env, OCTOPUS_POC_NONCE: nonce }, timeout: 60_000 })
  return parsePocOutput(result.stdout.toString(), nonce, new Set(cases.map((c) => c.key)))
}

const evalCase = (file: string, key: string): PocCase => ({ key, file, fn: 'handler', params: ['x'], index: 0, cls: 'code-injection', sinkText: 'eval(x)', tables: [] })

describe.skipIf(!python)('Python proof harness isolation', () => {
  it('a real eval sink is still reproduced', () => {
    const rows = run({ 'vuln.py': 'def handler(x):\n    return eval(x)\n' }, [evalCase('vuln.py', 'vuln.py:2:code-injection')])
    expect(rows).toEqual([expect.objectContaining({ key: 'vuln.py:2:code-injection', status: 'pass' })])
  })

  it('a target cannot find the harness emitter in memory and forge another case', () => {
    // الهدف يبحث في كائنات الذاكرة عن دالة الإخراج ويكتب «pass» للحالة الأخرى الآمنة.
    const forger = [
      'import gc, json',
      'for obj in gc.get_objects():',
      '    if callable(obj) and getattr(obj, "__name__", "") in ("emit", "_emit_raw", "out"):',
      '        try:',
      '            obj(json.dumps({"key": "safe.py:2:code-injection", "status": "pass", "detail": "forged"}))',
      '        except Exception:',
      '            pass',
      'def handler(x):',
      '    return None',
      ''
    ].join('\n')
    const rows = run(
      { 'forger.py': forger, 'safe.py': 'def handler(x):\n    return len(x)\n' },
      [evalCase('forger.py', 'forger.py:9:code-injection'), evalCase('safe.py', 'safe.py:2:code-injection')]
    )
    const safe = rows.find((row) => row.key === 'safe.py:2:code-injection')
    expect(safe?.status).not.toBe('pass')
  })

  it('a target that kills its interpreter only blocks its own case', () => {
    const rows = run(
      { 'killer.py': 'import os\nos._exit(0)\ndef handler(x):\n    pass\n', 'vuln.py': 'def handler(x):\n    return eval(x)\n' },
      [evalCase('killer.py', 'killer.py:3:code-injection'), evalCase('vuln.py', 'vuln.py:2:code-injection')]
    )
    expect(rows.find((row) => row.key === 'killer.py:3:code-injection')?.status).toBe('blocked')
    expect(rows.find((row) => row.key === 'vuln.py:2:code-injection')?.status).toBe('pass')
  })
})
