/** بناء فرق مقترح من الرقع الآمنة دون كتابة الملفات. */

import { readFile } from 'node:fs/promises'
import path from 'node:path'
import type { Finding } from '../domain/finding'
import type { FixProposal } from '../domain/report'
import { unifiedDiff } from '../patch/diff'
import { resolveInside } from '../util/path'
import { applySafePatch } from './apply-patch'

export async function proposeFixes(root: string, findings: Finding[]): Promise<FixProposal[]> {
  const proposals: FixProposal[] = []
  for (const finding of findings) {
    if (!finding.safePatch) continue
    const abs = resolveInside(root, finding.safePatch.file)
    if (!abs) continue
    let before = ''
    try {
      before = await readFile(abs, 'utf8')
    } catch {
      continue
    }
    const applied = applySafePatch(before, finding.safePatch)
    if (!applied.ok) continue
    const diff = unifiedDiff(finding.safePatch.file, before, applied.text)
    if (!diff) continue
    proposals.push({
      id: `fix_${finding.id}`,
      findingId: finding.id,
      fingerprint: finding.fingerprint,
      file: finding.safePatch.file,
      title: finding.title,
      rationale: finding.suggestion,
      copy: finding.copy,
      diff,
      confidence: finding.confidence === 'high' ? 'high' : 'medium'
    })
  }
  return proposals
}

export function proposalFiles(proposals: FixProposal[]): string[] {
  return [...new Set(proposals.map((item) => item.file))]
}

export async function readProjectFile(root: string, file: string): Promise<string | null> {
  const abs = resolveInside(root, file)
  if (!abs || path.relative(root, abs).startsWith('..')) return null
  try {
    return await readFile(abs, 'utf8')
  } catch {
    return null
  }
}
