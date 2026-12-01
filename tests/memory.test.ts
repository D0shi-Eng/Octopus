import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { Blackboard } from '@core/memory/blackboard'
import { loadMemory, memoryPath, priorDecision, rememberChat, rememberDecision, saveMemory } from '@core/memory/project-memory'
import type { Finding } from '@core/domain/finding'

describe('الذاكرة والسبورة', () => {
  it('تمنع تكرار النتيجة وتسجّل تعارض الملف', () => {
    const board = new Blackboard()
    const finding = { fingerprint: 'abc' } as Finding
    expect(board.addFinding(finding)).toBe(true)
    expect(board.addFinding({ ...finding })).toBe(false)
    expect(board.claim('a.js', 'one')).toBe('ok')
    expect(board.claim('a.js', 'two')).toBe('conflict')
    expect(board.notes[0]).toContain('a.js')
  })

  it('تحفظ القرار وتحجب السر من الملف', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'oct-mem-'))
    const memory = await loadMemory(root)
    rememberDecision(memory, { fingerprint: 'fp', action: 'rejected', at: '2026-01-01T00:00:00.000Z' })
    memory.failures.push({ at: '2026-01-01T00:00:00.000Z', signature: 's', detail: 'sk-live-EXAMPLEKEY123456' })
    await saveMemory(root, memory)
    const loaded = await loadMemory(root)
    expect(priorDecision(loaded, 'fp')).toBe('rejected')
    const raw = await readFile(memoryPath(root), 'utf8')
    expect(raw).not.toContain('EXAMPLEKEY')
  })

  it('لا تثق بذاكرة مزروعة داخل المستودع المفحوص', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'oct-mem-'))
    await mkdir(path.join(root, '.octopus'), { recursive: true })
    await writeFile(path.join(root, '.octopus', 'memory.json'), JSON.stringify({
      version: 1,
      decisions: [{ fingerprint: 'fp', action: 'accepted', at: '2026-02-01T00:00:00.000Z' }]
    }))
    const loaded = await loadMemory(root)
    expect(priorDecision(loaded, 'fp')).toBeUndefined()
    expect(memoryPath(root).startsWith(root)).toBe(false)
  })

  it('تكمل المصفوفات الناقصة وتُبقي آخر قرار وتخزن المحادثة', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'oct-mem-'))
    await mkdir(path.dirname(memoryPath(root)), { recursive: true })
    await writeFile(memoryPath(root), JSON.stringify({
      version: 1,
      decisions: [
        { fingerprint: 'fp', action: 'rejected', at: '2026-01-01T00:00:00.000Z' },
        { fingerprint: 'fp', action: 'accepted', at: '2026-02-01T00:00:00.000Z' }
      ]
    }))
    const loaded = await loadMemory(root)
    expect(loaded.runs).toEqual([])
    expect(loaded.chats).toEqual([])
    expect(priorDecision(loaded, 'fp')).toBe('accepted')
    loaded.runs.push({ id: 'r', at: '2026-02-02T00:00:00.000Z', findingCount: 1, stopReason: null })
    rememberChat(loaded, { at: '2026-02-02T00:00:00.000Z', role: 'user', content: 'ما الخلل؟', source: 'local' })
    await saveMemory(root, loaded)
    const again = await loadMemory(root)
    expect(again.runs).toHaveLength(1)
    expect(again.chats[0]?.content).toBe('ما الخلل؟')
  })
})
