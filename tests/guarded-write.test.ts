import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { contentDigest, guardedWrite, SnapshotConflictError } from '../src/core/fix/snapshot'

const dirs: string[] = []
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }) })

function file(text: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'octopus-gw-'))
  dirs.push(dir)
  const abs = path.join(dir, 'a.js')
  writeFileSync(abs, text)
  return abs
}

describe('guardedWrite (F01)', () => {
  it('replaces the file when it still has the expected content', async () => {
    const abs = file('old')
    await guardedWrite(abs, [contentDigest('old')], 'new')
    expect(readFileSync(abs, 'utf8')).toBe('new')
    expect(readdirSync(path.dirname(abs))).toEqual(['a.js'])
  })

  it('refuses to overwrite an edit made after the patch was built, and leaves no temp file', async () => {
    const abs = file('old')
    const expected = [contentDigest('old')]
    writeFileSync(abs, 'user edit') // حفظ المحرر بين بناء الرقعة والكتابة
    await expect(guardedWrite(abs, expected, 'new')).rejects.toBeInstanceOf(SnapshotConflictError)
    expect(readFileSync(abs, 'utf8')).toBe('user edit')
    expect(readdirSync(path.dirname(abs))).toEqual(['a.js'])
  })

  it('refuses when the target was deleted', async () => {
    const abs = file('old')
    rmSync(abs)
    await expect(guardedWrite(abs, [contentDigest('old')], 'new')).rejects.toBeInstanceOf(SnapshotConflictError)
  })
})

describe('guardedWrite is conditional, not just atomic (Codex review)', () => {
  it('two concurrent writers expecting the same base: exactly one wins, the other gets a conflict', async () => {
    const abs = file('old')
    const results = await Promise.allSettled([guardedWrite(abs, [contentDigest('old')], 'A'), guardedWrite(abs, [contentDigest('old')], 'B')])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect(['A', 'B']).toContain(readFileSync(abs, 'utf8'))
    expect(readdirSync(path.dirname(abs))).toEqual(['a.js'])
  })
})
