/** يرفض تغليف ويندوز إن انزلق Electron عن 45.2.3 أو إن الشجرة مدموجة. */

import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

const pin = '45.2.3'
const root = process.cwd()
const requireBinary = process.argv.includes('--require-binary')

function fail(message) {
  console.error(message)
  process.exit(1)
}

const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'))
if (pkg.devDependencies?.electron !== pin) {
  fail(`package.json electron يجب أن يكون ${pin} بلا مدى. الموجود: ${pkg.devDependencies?.electron}`)
}

const yml = readFileSync(path.join(root, 'electron-builder.yml'), 'utf8')
if (!/electronVersion:\s*["']?45\.2\.3["']?/.test(yml)) {
  fail('electron-builder.yml يجب أن يثبت electronVersion: 45.2.3 حتى لا يُعاد استخدام وقت تشغيل 44.7.0.')
}

for (const nested of ['src/src', 'build/build']) {
  if (existsSync(path.join(root, nested))) {
    fail(`${nested} موجود. هذه شجرة مدموجة. استخرج الأرشيف في مجلد جديد ولا تغطِّ C:\\Dev7\\Octopus.`)
  }
}

const electronPkg = path.join(root, 'node_modules', 'electron', 'package.json')
if (!existsSync(electronPkg)) fail('node_modules/electron غير موجود. نفّذ npm ci في الاستخراج النظيف أولاً.')
const installed = JSON.parse(readFileSync(electronPkg, 'utf8')).version
if (installed !== pin) fail(`حزمة electron المثبتة ${installed} وليست ${pin}.`)

const distVersion = path.join(root, 'node_modules', 'electron', 'dist', 'version')
if (existsSync(distVersion)) {
  const got = readFileSync(distVersion, 'utf8').trim().replace(/^v/, '')
  if (got !== pin) {
    fail(`ثنائي Electron هو ${got} وليس ${pin}. لا تنسخ C:\\Dev7\\Octopus\\runtime (لوحظ 44.7.0). شغّل: node node_modules/electron/install.js`)
  }
} else if (requireBinary) {
  fail(
    `node_modules/electron/dist/version غير موجود. حزمة npm ${pin} ليست الثنائي. أرشيفات 31.7.7 و40.10.2 و44.7.0 لا تُستبدل. شغّل: node node_modules/electron/install.js`
  )
}

for (const key of ['ELECTRON_OVERRIDE_DIST_PATH', 'ELECTRON_DIST']) {
  const override = process.env[key]
  if (!override) continue
  const versionFile = path.join(override, 'version')
  const got = existsSync(versionFile) ? readFileSync(versionFile, 'utf8').trim().replace(/^v/, '') : ''
  if (got !== pin) {
    fail(`${key}=${override} نسخته ${got || 'غير معروفة'}. التغليف يرفضه. الإصدار المعلن ${pin}.`)
  }
}

console.log(requireBinary ? `electron binary ${pin}` : `electron pin ${pin}`)
