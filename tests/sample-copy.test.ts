import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { prepareWritableSample } from '../src/main/sample-copy'

describe('نسخة المثال القابلة للكتابة', () => {
  it('تعيد السر بعد تعديل النسخة ولا تمس المصدر', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'oct-sample-'))
    const source = path.join(root, 'source')
    const dest = path.join(root, 'dest')
    await import('node:fs/promises').then((fs) => fs.mkdir(source, { recursive: true }))
    await writeFile(path.join(source, 'config.js'), 'export const apiKey = "sk-live-EXAMPLEKEY123456";\n')
    await prepareWritableSample(source, dest)
    await writeFile(path.join(dest, 'config.js'), 'clean\n')
    await prepareWritableSample(source, dest)
    expect(await readFile(path.join(dest, 'config.js'), 'utf8')).toContain('sk-live-EXAMPLEKEY123456')
    expect(await readFile(path.join(source, 'config.js'), 'utf8')).toContain('sk-live-EXAMPLEKEY123456')
    await rm(root, { recursive: true, force: true })
  })
})