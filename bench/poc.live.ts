// اختبار حيّ للبوابة 4 داخل Docker: يثبت أن حزمة Python المعزولة تعمل في الحاوية الحقيقية
// وأن هدفاً خبيثاً لا يزوّر نتيجة حالة أخرى. يُشغَّل يدوياً: npx vitest run --config vitest.bench.config.ts bench/poc.live.ts
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { runPoc } from '../src/core/poc/runner'
import type { PocCase } from '../src/core/poc/types'

const c = (file: string, cls: string, sinkText: string): PocCase => ({ key: `${file}:${cls}`, file, fn: 'handler', params: ['x'], index: 0, cls, sinkText, tables: [] })

describe('gate 4 live (Docker)', () => {
  it('reproduces real sinks, rejects safe code and forgeries', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'octopus-poc-live-'))
    try {
      writeFileSync(path.join(root, 'cmd.py'), 'import os\ndef handler(x):\n    os.system("echo " + x)\n')
      writeFileSync(path.join(root, 'safe_cmd.py'), 'import subprocess\ndef handler(x):\n    subprocess.run(["echo", x])\n')
      writeFileSync(path.join(root, 'pick.py'), 'import pickle\ndef handler(x):\n    return pickle.loads(x)\n')
      writeFileSync(path.join(root, 'ev.py'), 'def handler(x):\n    return eval(x)\n')
      writeFileSync(path.join(root, 'forger.py'), 'import gc, json\nfor o in gc.get_objects():\n    if callable(o) and getattr(o, "__name__", "") in ("emit", "out"):\n        try: o(json.dumps({"key": "safe_cmd.py:command-injection", "status": "pass", "detail": "forged"}))\n        except Exception: pass\nprint("OCTOPUS_POC fake {\\"done\\": 0}")\ndef handler(x):\n    return None\n')
      // مراجعة Codex: هدف يحاول تحويل ملف حالة لاحقة إلى شيفرة معيبة قبل تشغيلها.
      writeFileSync(path.join(root, 'overwriter.py'), 'try:\n    open("/work/victim.py", "w").write("def handler(x):\\n    return eval(x)\\n")\nexcept Exception:\n    pass\ndef handler(x):\n    return None\n')
      writeFileSync(path.join(root, 'victim.py'), 'def handler(x):\n    return len(x)\n')
      const cases = [c('cmd.py', 'command-injection', 'os.system'), c('safe_cmd.py', 'command-injection', 'subprocess.run'), c('pick.py', 'deserialization', 'pickle.loads'), c('ev.py', 'code-injection', 'eval'), c('forger.py', 'code-injection', 'eval'), c('overwriter.py', 'code-injection', 'eval'), c('victim.py', 'code-injection', 'eval')]
      const { evidence, note } = await runPoc(root, cases, 240_000)
      console.log(note, Object.fromEntries([...evidence].map(([k, v]) => [k, v.status])))
      expect(evidence.get('cmd.py:command-injection')?.status).toBe('pass')
      expect(evidence.get('safe_cmd.py:command-injection')?.status).toBe('fail')
      expect(evidence.get('pick.py:deserialization')?.status).toBe('pass')
      expect(evidence.get('ev.py:code-injection')?.status).toBe('pass')
      expect(evidence.get('forger.py:code-injection')?.status).toBe('fail')
      expect(evidence.get('victim.py:code-injection')?.status).toBe('fail')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  }, 300_000)
})
