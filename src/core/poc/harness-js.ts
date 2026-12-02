/**
 * حزمة إثبات JavaScript: تستورد الدالة المصدّرة وتمرر حمولة إلى الوسيط الذي يصل إلى المصرف،
 * ثم تقيس أثراً مرصوداً (علامة عامة، نص SQL مسجّل، innerHTML، ملف في /tmp). لا شبكة ولا خروج من الحاوية.
 */

import type { PocCase } from './types'

// لا يبدأ أي سطر في هذا الملف بكلمة import داخل القالب: electron-vite يحقن رقع CommonJS بعد آخر
// سطر استيراد يجده، ولو كان داخل نص، فيكسر حزمة العملية الرئيسية.
const HEADER = [
  "import { pathToFileURL } from 'node:url'",
  "import { existsSync, readFileSync, rmSync } from 'node:fs'"
].join('\n')

export function jsHarness(cases: PocCase[]): string {
  return `${HEADER}
const cases = ${JSON.stringify(cases)}
// المفتاح يُحذف من البيئة قبل استيراد الهدف، والكتابة عبر write الأصلي المحفوظ.
const NONCE = process.env.OCTOPUS_POC_NONCE ?? ''
delete process.env.OCTOPUS_POC_NONCE
const write = process.stdout.write.bind(process.stdout)
const out = (c, status, detail) => write('OCTOPUS_POC ' + NONCE + ' ' + JSON.stringify({ key: c.key, status, detail }) + '\\n')
const settle = async (value) => { try { return await value } catch (error) { return { __error: String(error) } } }
function recorder(log) {
  const fn = function () {}
  return new Proxy(fn, {
    get: (_t, prop) => (prop === 'then' ? undefined : prop === 'innerHTML' || prop === 'outerHTML' ? (log.html ?? '') : (...args) => { if (typeof args[0] === 'string') log.sql.push(args[0]); return recorder(log) }),
    set: (_t, prop, value) => { if (prop === 'innerHTML' || prop === 'outerHTML') log.html = String(value); return true },
    apply: (_t, _this, args) => { if (typeof args[0] === 'string') log.sql.push(args[0]); return recorder(log) }
  })
}
for (const c of cases) {
  write('OCTOPUS_POC ' + NONCE + ' ' + JSON.stringify({ begin: c.key }) + '\\n')
  // كل حالة تبدأ بلا علامات من حالة سابقة.
  for (const marker of ['/tmp/octopus_cmd']) rmSync(marker, { force: true })
  try {
    const mod = await import(pathToFileURL('/work/' + c.file).href)
    const fn = mod[c.fn] ?? mod.default?.[c.fn]
    if (typeof fn !== 'function') { out(c, 'blocked', 'function ' + c.fn + ' is not exported'); continue }
    const log = { sql: [], html: '' }
    const args = c.params.map(() => recorder(log))
    if (c.cls === 'code-injection') {
      globalThis.__OCTOPUS_POC__ = 0
      args[c.index] = 'globalThis.__OCTOPUS_POC__ = 6 * 7'
      await settle(fn(...args))
      globalThis.__OCTOPUS_POC__ === 42 ? out(c, 'pass', 'payload expression was evaluated (marker = 42)') : out(c, 'fail', 'payload was not evaluated')
    } else if (c.cls === 'sqli') {
      const payload = "1 OR '1'='1' --"
      args[c.index] = payload
      const ret = await settle(fn(...args))
      const texts = [...log.sql, typeof ret === 'string' ? ret : '']
      texts.some((t) => t.includes(payload)) ? out(c, 'pass', 'payload appears verbatim in the SQL text') : out(c, 'fail', 'payload did not reach SQL text')
    } else if (c.cls === 'xss') {
      const payload = '<img src=x onerror=alert(1)>'
      args[c.index] = payload
      await settle(fn(...args))
      ;(log.html ?? '').includes(payload) ? out(c, 'pass', 'payload was written as raw HTML') : out(c, 'fail', 'payload was not written as HTML')
    } else if (c.cls === 'path-traversal') {
      args[c.index] = '../../../../../../etc/hostname'
      const ret = await settle(fn(...args))
      const expected = readFileSync('/etc/hostname', 'utf8')
      String(ret?.toString?.() ?? '').includes(expected.trim()) ? out(c, 'pass', 'read a file outside the intended directory') : out(c, 'fail', 'traversal path was not read')
    } else if (c.cls === 'command-injection') {
      args[c.index] = 'x; echo OCTOPUS > /tmp/octopus_cmd'
      await settle(fn(...args))
      await new Promise((r) => setTimeout(r, 1500))
      existsSync('/tmp/octopus_cmd') ? out(c, 'pass', 'injected shell command ran') : out(c, 'fail', 'injected command did not run')
    } else out(c, 'blocked', 'no JavaScript proof template for ' + c.cls)
  } catch (error) {
    out(c, 'blocked', 'harness error: ' + String(error).slice(0, 200))
  }
}
write('OCTOPUS_POC ' + NONCE + ' ' + JSON.stringify({ done: cases.length }) + '\\n')
`
}
