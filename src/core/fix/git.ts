/** فرع إصلاح فقط إن كان المستودع هو مجلد المشروع نفسه وكان نظيفاً. */

import path from 'node:path'
import { runAllowed } from '../tools/command'
import type { GitBackupReason } from './git-reason'

export type { GitBackupReason } from './git-reason'

export interface GitPrep {
  mode: 'branch' | 'backup'
  branch?: string
  originalBranch?: string
  reason?: GitBackupReason
}

export async function prepareGit(root: string, branch: string): Promise<GitPrep> {
  const top = await runAllowed('git', ['rev-parse', '--show-toplevel'], root, 10_000)
  if (top.exitCode !== 0) return { mode: 'backup', reason: 'not-a-repo' }
  if (path.resolve(top.output.trim()) !== path.resolve(root)) {
    return { mode: 'backup', reason: 'parent-repo' }
  }
  const status = await runAllowed('git', ['status', '--porcelain'], root, 10_000)
  if (status.output.trim()) return { mode: 'backup', reason: 'dirty' }
  const current = await runAllowed('git', ['branch', '--show-current'], root, 10_000)
  const originalBranch = current.output.trim() || undefined
  const created = await runAllowed('git', ['checkout', '-b', branch], root, 10_000)
  if (created.exitCode !== 0) return { mode: 'backup', originalBranch, reason: 'branch-failed' }
  return { mode: 'branch', branch, originalBranch }
}

export async function rollbackGit(root: string, prep: GitPrep): Promise<void> {
  if (prep.mode !== 'branch' || !prep.originalBranch || !prep.branch) return
  await runAllowed('git', ['checkout', prep.originalBranch], root, 10_000)
  await runAllowed('git', ['branch', '-D', prep.branch], root, 10_000)
}
