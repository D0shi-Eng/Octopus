/**
 * إعادة اختبار على ويندوز بلا تثبيت وبلا لمس AppData أو الاختصارات أو المشاريع.
 * مدقق Cloudflare الأصلي يُشغَّل كما هو. فشل «OS no-follow … unavailable» قيد المنصة وليس نجاحاً.
 *
 *   node scripts/windows-retest.mjs
 *   node scripts/windows-retest.mjs --e2e
 *   set OCTOPUS_E2E_EXE=release\win-unpacked\Octopus.exe
 *   set OCTOPUS_E2E_OUTPUT=verification-logs\e2e
 */

import { spawnSync } from 'node:child_process'
import path from 'node:path'

const upstream = [
  'catalog/skills/security-audit/validate-findings.test.cjs',
  'catalog/skills/security-audit/validate-coverage-ledger.test.cjs'
]
const unsupported = 'OS no-follow and nonblocking input protection is unavailable'
const run = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...upstream], { encoding: 'utf8' })
const output = `${run.stdout || ''}\n${run.stderr || ''}`
const blocks = output.split(/\n(?=not ok )/).filter((block) => block.startsWith('not ok'))
const unexpected = blocks.filter((block) => !block.includes(unsupported))
const summary = [...output.matchAll(/^# (tests|pass|fail|skipped) (\d+)/gm)]
console.log(`upstream node:test exit ${run.status}`)
for (const item of summary) console.log(`upstream ${item[1]}=${item[2]}`)
const onlyUnsupported = blocks.length > 0 && unexpected.length === 0
let exit = 0
if (process.platform === 'win32' && onlyUnsupported) {
  console.log(`UPSTREAM_UNSUPPORTED ${blocks.length} Cloudflare CLI tests need O_NOFOLLOW. They are not product passes. Vendor files were not changed.`)
} else if (run.status !== 0) {
  console.error(unexpected.length ? `unexpected upstream failures: ${unexpected.join('; ')}` : 'upstream validators failed')
  exit = run.status || 1
} else {
  console.log('upstream validators passed on this platform')
}

const product = spawnSync(process.execPath, [path.join('node_modules', 'vitest', 'vitest.mjs'), 'run', 'tests/safe-file.test.ts', 'tests/security-audit-skill.test.ts', 'tests/sample-intact.test.ts'], {
  encoding: 'utf8',
  shell: false
})
process.stdout.write(product.stdout || '')
process.stderr.write(product.stderr || '')
if (product.status !== 0) exit = product.status || 1

let e2eStatus = 0
if (process.argv.includes('--e2e')) {
  const e2e = spawnSync(process.execPath, ['scripts/e2e-electron.mjs'], { stdio: 'inherit', shell: false })
  e2eStatus = e2e.status || 0
  if (e2eStatus !== 0) exit = e2eStatus
}
console.log(`retest exit ${exit} upstream=${run.status} product=${product.status} e2e=${process.argv.includes('--e2e') ? e2eStatus : 'skipped'}`)
process.exit(exit)
