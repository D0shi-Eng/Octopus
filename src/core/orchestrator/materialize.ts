/** إعادة الملفات من اللقطة ثم تطبيق الرقع المقبولة بالترتيب. */

import { readFile } from 'node:fs/promises'
import type { Finding } from '../domain/finding'
import type { FixProposal } from '../domain/report'
import { Blackboard } from '../memory/blackboard'
import { resolveInside } from '../util/path'
import { applySafePatch } from '../fix/apply-patch'
import { contentDigest, guardedWrite, recordWritten, restoreSnapshot } from '../fix/snapshot'

export interface MaterializeResult {
  applied: string[]
  failed: Array<{ id: string; error: string }>
  notes: string[]
  touched: string[]
}

export async function materializeAccepted(
  root: string,
  runId: string,
  findings: Finding[],
  proposals: FixProposal[],
  acceptedIds: Set<string>
): Promise<MaterializeResult> {
  await restoreSnapshot(root, runId)
  const board = new Blackboard()
  const applied: string[] = []
  const failed: Array<{ id: string; error: string }> = []
  const texts = new Map<string, string>()
  const bases = new Map<string, string>()
  const accepted = proposals.filter((item) => acceptedIds.has(item.id))
  for (const proposal of accepted) {
    const finding = findings.find((item) => item.id === proposal.findingId)
    const patch = finding?.safePatch
    if (!patch) {
      failed.push({ id: proposal.id, error: 'لا توجد رقعة آمنة' })
      continue
    }
    const claim = board.claim(patch.file, finding.agentId)
    void claim
    const current = texts.get(patch.file) ?? (await readOriginal(root, patch.file))
    if (current == null) {
      failed.push({ id: proposal.id, error: 'تعذّرت قراءة الملف' })
      continue
    }
    if (!bases.has(patch.file)) bases.set(patch.file, current)
    const next = applySafePatch(current, patch)
    if (!next.ok) {
      failed.push({ id: proposal.id, error: next.error })
      continue
    }
    texts.set(patch.file, next.text)
    applied.push(proposal.id)
  }
  for (const [file, text] of texts) {
    const abs = resolveInside(root, file)
    if (!abs) continue
    // الملف يجب أن يبقى بالمحتوى الذي بُنيت عليه الرقعة حتى لحظة الاستبدال.
    await guardedWrite(abs, [contentDigest(bases.get(file) ?? '')], text)
    await recordWritten(root, runId, file, text)
  }
  return { applied, failed, notes: board.notes, touched: [...texts.keys()] }
}

async function readOriginal(root: string, file: string): Promise<string | null> {
  const abs = resolveInside(root, file)
  if (!abs) return null
  try {
    return await readFile(abs, 'utf8')
  } catch {
    return null
  }
}
