/** يرفض التغليف إذا غيّرت تجربة إصلاح ملفات العينة المعيبة. */
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..', 'examples', 'vulnerable-shop')
const config = readFileSync(join(root, 'src', 'config.js'), 'utf8')
const render = readFileSync(join(root, 'src', 'render.js'), 'utf8')
const auth = readFileSync(join(root, 'src', 'auth.js'), 'utf8')
const problems = []
if (!config.includes('sk-live-EXAMPLEKEY123456')) problems.push('config.js فقد السر المضمّن')
if (config.includes('process.env.API_KEY')) problems.push('config.js نُقل إلى process.env')
if (!render.includes('el.innerHTML = name')) problems.push('render.js فقد innerHTML')
if (render.includes('textContent')) problems.push('render.js صار textContent')
if (!auth.includes('eval(')) problems.push('auth.js فقد eval')
if (existsSync(join(root, '.octopus', 'memory.json'))) problems.push('بقايا .octopus/memory.json داخل العينة')
if (problems.length) {
  console.error(problems.join('\n'))
  process.exit(1)
}
console.log('العينة المعيبة سليمة')
