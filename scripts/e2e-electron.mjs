/** واجهة Electron حقيقية: مجلد تجريبي، فحص، تقرير، إصلاح، تحقق، تراجع، محادثة، تنقل، لغتان. */

import { spawn } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const port = Number(process.env.OCTOPUS_E2E_PORT || 9337)
const root = process.cwd()
const outputDir = process.env.OCTOPUS_E2E_OUTPUT || ''

function fail(message) {
  console.error(message)
  throw new Error(message)
}

async function waitJson() {
  const started = Date.now()
  while (Date.now() - started < 20_000) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`)
      if (response.ok) {
        const pages = await response.json()
        const page = pages.find((item) => item.type === 'page' && item.webSocketDebuggerUrl)
        if (page) return page
      }
    } catch {
      /* النافذة لم تفتح بعد */
    }
    await delay(200)
  }
  fail('لم تُفتح نافذة Electron')
}

function cdp(ws) {
  let seq = 0
  const pending = new Map()
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data)
    if (!message.id || !pending.has(message.id)) return
    const waiter = pending.get(message.id)
    pending.delete(message.id)
    if (message.error) waiter.reject(new Error(JSON.stringify(message.error)))
    else waiter.resolve(message.result)
  })
  return (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq
    pending.set(id, { resolve, reject })
    ws.send(JSON.stringify({ id, method, params }))
  })
}

const pageScript = String.raw`
async function clickText(text) {
  const started = Date.now()
  while (Date.now() - started < 15000) {
    const button = [...document.querySelectorAll('button')].find((item) => item.textContent.includes(text) && !item.disabled)
    if (button) { button.click(); return }
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
  throw new Error('زر غير موجود: ' + text)
}
async function waitText(text) {
  const started = Date.now()
  while (Date.now() - started < 90000) {
    if (document.body.innerText.includes(text)) return
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  throw new Error('لم يظهر النص: ' + text + '\n' + document.body.innerText.slice(0, 500))
}
const log = []
// الصفحة قد لا تكون اكتملت عند أول اتصال؛ ننتظر وسم CSP بدل الحكم مبكراً.
let csp = null
const cspWait = Date.now()
while (!csp && Date.now() - cspWait < 10000) {
  csp = document.querySelector('meta[http-equiv="Content-Security-Policy"]')
  if (!csp) await new Promise((resolve) => setTimeout(resolve, 100))
}
if (!csp || /unsafe-eval/i.test(csp.getAttribute('content') || '')) throw new Error('csp missing or unsafe-eval')
log.push('csp')
await clickText('اختيار مجلد')
await waitText('e2e-folder')
log.push('folder')
await clickText('المشروع التجريبي')
await waitText('vulnerable-shop')
log.push('sample')
await clickText('ابدأ الفحص')
await waitText('ملفات قُرئت')
const finding = document.querySelector('.file-group button')
if (!finding) throw new Error('لا ملاحظة قابلة للفتح')
finding.click()
await waitText('اسأل عن هذه')
log.push('report:' + document.querySelectorAll('article').length)
if (!document.querySelector('.verdict')) throw new Error('حكم التحقق غير ظاهر في التقرير')
log.push('verdicts:' + document.querySelectorAll('.verdict[data-verdict="confirmed"]').length)
const active = document.querySelector('.sev-btn[data-active="true"]')
if (!active) throw new Error('لا زر درجة مفعّل')
log.push('filter:' + (active.textContent || '').trim())
const ask = [...document.querySelectorAll('button')].find((item) => item.textContent.includes('اسأل عن هذه'))
if (!ask) throw new Error('زر اسأل عن هذه غير ظاهر')
ask.click()
await waitText('السؤال عن:')
const focus = document.body.innerText.match(/السؤال عن:\s*(\S+)/)
log.push('focus:' + (focus ? focus[1] : 'missing'))
await clickText('كيف يُغلق الإصلاح؟')
await waitText('لا يوجد نموذج')
log.push('chat')
await clickText('البداية')
await waitText('المشروع التجريبي')
await clickText('المحادثة')
await waitText('لا يوجد نموذج')
log.push('chat-kept')
await clickText('الإصلاح')
await waitText('اقبل هذه الرقعة')
await clickText('اقبل هذه الرقعة')
await clickText('طبّق المقبول')
await waitText('طُبّق')
log.push('applied')
await clickText('تحقق')
await waitText('بعد التحقق')
log.push('verified')
await clickText('تراجع')
await waitText('ماذا أراجع الآن')
log.push('rolled-back')
await clickText('الإعدادات')
const openai = [...document.querySelectorAll('button')].find((item) => item.textContent.includes('أوبن إيه آي'))
if (!openai) throw new Error('بطاقة أوبن إيه آي غير ظاهرة')
openai.click()
let ids = []
const modelWait = Date.now()
while (Date.now() - modelWait < 5000) {
  ids = [...document.querySelectorAll('select option')].map((item) => item.value)
  if (ids.includes('gpt-6.1-sol')) break
  await new Promise((resolve) => setTimeout(resolve, 100))
}
if (!ids.includes('gpt-6.1-sol')) throw new Error('قائمة النماذج: ' + ids.join(','))
log.push('models:' + ids.length)
await waitText('كلود كود')
log.push('cli')
return log
`

const englishScript = String.raw`
async function clickText(text) {
  const button = [...document.querySelectorAll('button')].find((item) => item.textContent.includes(text) && !item.disabled)
  if (!button) throw new Error('زر غير موجود: ' + text)
  button.click()
}
await clickText('English')
await new Promise((resolve) => setTimeout(resolve, 300))
if (document.documentElement.lang !== 'en' || document.documentElement.dir !== 'ltr' || document.title !== 'Octopus') {
  throw new Error('اللغة الإنجليزية لم تُطبّق')
}
let claude = null
const cliWait = Date.now()
while (Date.now() - cliWait < 5000) {
  claude = [...document.querySelectorAll('strong')].find((item) => item.textContent.includes('Claude Code'))
  if (claude) break
  await new Promise((resolve) => setTimeout(resolve, 100))
}
if (!claude) throw new Error('Claude Code missing')
if (!document.body.innerText.includes('Provider')) throw new Error('provider rail missing')
return 'english'
`

const userData = await mkdtemp(path.join(tmpdir(), 'octopus-e2e-user-'))
const picked = await mkdtemp(path.join(tmpdir(), 'octopus-e2e-folder-'))
const shotDir = outputDir || await mkdtemp(path.join(tmpdir(), 'octopus-e2e-out-'))
await mkdir(shotDir, { recursive: true })
await writeFile(path.join(picked, 'package.json'), '{"name":"e2e-folder","private":true}\n')
await writeFile(path.join(picked, 'index.js'), 'export const ready = true\n')
const packaged = process.env.OCTOPUS_E2E_EXE
const electron = packaged || path.join(root, 'node_modules', 'electron', 'dist', process.platform === 'win32' ? 'electron.exe' : 'electron')
const launch = packaged ? [electron] : [electron, '.']
const env = { ...process.env, OCTOPUS_E2E: '1', OCTOPUS_E2E_DIR: picked }
if (process.platform !== 'win32' && !env.DISPLAY) env.DISPLAY = ':1'
const child = spawn(launch[0], [...launch.slice(1), `--remote-debugging-port=${port}`, `--user-data-dir=${userData}`], {
  cwd: root,
  env,
  stdio: ['ignore', 'pipe', 'pipe']
})
let stderr = ''
child.stderr.on('data', (chunk) => { stderr += chunk.toString() })
try {
  const page = await waitJson()
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve)
    ws.addEventListener('error', () => reject(new Error('websocket')))
  })
  const call = cdp(ws)
  await call('Runtime.enable')
  const ran = await call('Runtime.evaluate', { expression: `(async () => { ${pageScript} })()`, awaitPromise: true, returnByValue: true })
  if (ran.exceptionDetails) fail(JSON.stringify(ran.exceptionDetails))
  console.log(JSON.stringify(ran.result.value))
  const arabic = await call('Page.captureScreenshot', { format: 'png' })
  await writeFile(path.join(shotDir, 'e2e-arabic-settings.png'), Buffer.from(arabic.data, 'base64'))
  const english = await call('Runtime.evaluate', { expression: `(async () => { ${englishScript} })()`, awaitPromise: true, returnByValue: true })
  if (english.exceptionDetails) fail(JSON.stringify(english.exceptionDetails))
  const shot = await call('Page.captureScreenshot', { format: 'png' })
  await writeFile(path.join(shotDir, 'e2e-english-settings.png'), Buffer.from(shot.data, 'base64'))
  // لقطة التقرير بعد إعادة الفحص بالإنجليزية: الأحكام والبوابات ظاهرة.
  const reportScript = String.raw`
async function clickText(text) {
  const button = [...document.querySelectorAll('button')].find((item) => item.textContent.includes(text) && !item.disabled)
  if (!button) throw new Error('missing button: ' + text)
  button.click()
}
await clickText('Report')
await new Promise((resolve) => setTimeout(resolve, 300))
const all = [...document.querySelectorAll('.sev-btn')].find((item) => item.textContent.includes('All'))
if (all) all.click()
await new Promise((resolve) => setTimeout(resolve, 200))
const confirmed = document.querySelector('.verdict[data-verdict="confirmed"]')
if (!confirmed) throw new Error('no confirmed verdict')
confirmed.closest('button').click()
await new Promise((resolve) => setTimeout(resolve, 300))
if (!document.querySelector('.gate-list')) throw new Error('gates not shown')
return 'report'
`
  const reportRun = await call('Runtime.evaluate', { expression: `(async () => { ${reportScript} })()`, awaitPromise: true, returnByValue: true })
  if (reportRun.exceptionDetails) fail(JSON.stringify(reportRun.exceptionDetails))
  const reportShot = await call('Page.captureScreenshot', { format: 'png' })
  await writeFile(path.join(shotDir, 'e2e-report-gates.png'), Buffer.from(reportShot.data, 'base64'))
  const sampleRoot = path.join(userData, 'samples', 'vulnerable-shop')
  const config = await readFile(path.join(sampleRoot, 'src', 'config.js'), 'utf8')
  const render = await readFile(path.join(sampleRoot, 'src', 'render.js'), 'utf8')
  const auth = await readFile(path.join(sampleRoot, 'src', 'auth.js'), 'utf8')
  if (!config.includes('sk-live-EXAMPLEKEY123456')) fail('النسخة القابلة للكتابة لم تُستعد بعد التراجع')
  if (!render.includes('innerHTML')) fail('innerHTML اختفى من النسخة بعد التراجع')
  if (!auth.includes('eval(')) fail('eval اختفى من النسخة بعد التراجع')
  const shipped = await readFile(path.join(root, 'examples', 'vulnerable-shop', 'src', 'config.js'), 'utf8')
  if (!shipped.includes('sk-live-EXAMPLEKEY123456')) fail('عينة المستودع تغيّرت')
  // الحالة في userData/projects/<بصمة>، ولا شيء داخل المشروع المفحوص.
  if (existsSync(path.join(sampleRoot, '.octopus'))) fail('الفحص كتب مجلد .octopus داخل المشروع')
  const projects = path.join(userData, 'projects')
  const stateDirs = existsSync(projects) ? readdirSync(projects).map((name) => path.join(projects, name, 'security-audit', 'findings.json')).filter((file) => existsSync(file)) : []
  if (stateDirs.length === 0) fail('سجل التدقيق غير موجود في مجلد الحالة')
  const audit = JSON.parse(await readFile(stateDirs[0], 'utf8'))
  if (!Array.isArray(audit) || !audit.some((item) => item && item.verdict === 'needs_validation')) fail('ملف تدقيق findings.json غير مكتوب أو بلا needs_validation')
  // التأكيد مسموح فقط بشاهدين مستقلين على الأقل وأثر ودرجة خطورة، ولا عوائق.
  const unbacked = audit.filter((item) => item && item.verdict === 'confirmed').filter((item) =>
    !item.severity || 'blockers' in item || !Array.isArray(item.evidence) || item.evidence.length < 2 || !Array.isArray(item.trace) || item.trace.length === 0)
  if (unbacked.length) fail('التدقيق أكّد نتيجة بلا ملاحظة مرصودة')
  console.log('e2e ok')
  console.log(`outputs ${shotDir}`)
  ws.close()
} finally {
  await stopChild(child)
  await removeOwned(userData)
  await removeOwned(picked)
  if (!outputDir) await removeOwned(shotDir)
}

async function stopChild(child) {
  if (!child || child.exitCode != null) return
  child.kill('SIGTERM')
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      resolve()
    }, 2000)
    child.once('exit', () => {
      clearTimeout(timer)
      resolve()
    })
  })
  await delay(300)
}

async function removeOwned(dir) {
  const base = await realpath(tmpdir())
  const real = await realpath(dir).catch(() => '')
  if (!real) return
  const name = path.basename(real)
  if (!name.startsWith('octopus-e2e-') || (real !== base && !real.startsWith(base + path.sep))) {
    throw new Error(`refusing to delete ${real}`)
  }
  let last = null
  for (let attempt = 0; attempt < 20; attempt++) {
    try {
      await rm(real, { recursive: true, force: true })
      return
    } catch (error) {
      last = error
      const code = error && error.code
      if (code !== 'EBUSY' && code !== 'EPERM' && code !== 'ENOTEMPTY') throw error
      await delay(250)
    }
  }
  throw last
}
if (stderr.includes('Error:')) console.error(stderr.slice(-2000))
