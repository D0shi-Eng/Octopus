/** يمنع شحن العينة بعد تجربة إصلاح غيّرت الملفات. */
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const root = path.join(process.cwd(), 'examples', 'vulnerable-shop')

describe('العينة المعيبة', () => {
  it('تحتفظ بالسر وinnerHTML وeval وليس بنسخة مُصلحة', () => {
    const config = readFileSync(path.join(root, 'src', 'config.js'), 'utf8')
    const render = readFileSync(path.join(root, 'src', 'render.js'), 'utf8')
    const auth = readFileSync(path.join(root, 'src', 'auth.js'), 'utf8')
    expect(config).toContain('sk-live-EXAMPLEKEY123456')
    expect(config).not.toContain('process.env.API_KEY')
    expect(render).toContain('el.innerHTML = name')
    expect(render).not.toContain('textContent')
    expect(auth).toContain('eval(')
    expect(existsSync(path.join(root, '.octopus', 'memory.json'))).toBe(false)
  })
})
