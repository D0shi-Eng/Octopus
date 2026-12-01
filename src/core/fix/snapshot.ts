/** نسخة من الملفات قبل الكتابة حتى يبقى التراجع كاملاً. */

import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { resolveInside } from '../util/path'
import { projectStateDir } from '../state/paths'

export function snapshotDir(root: string, runId: string): string {
  return path.join(projectStateDir(root), 'snapshots', runId.replace(/[^\w-]/g, ''))
}

export async function saveSnapshot(root: string, runId: string, relativeFiles: string[]): Promise<void> {
  const dir = snapshotDir(root, runId)
  await mkdir(dir, { recursive: true })
  const unique = [...new Set(relativeFiles)]
  for (const file of unique) {
    const source = resolveInside(root, file)
    if (!source) continue
    const target = path.join(dir, file)
    await mkdir(path.dirname(target), { recursive: true })
    await writeFile(target, await readFile(source, 'utf8'), 'utf8')
  }
  await writeFile(path.join(dir, '_manifest.json'), JSON.stringify(unique), 'utf8')
}

export async function restoreSnapshot(root: string, runId: string): Promise<string[]> {
  const dir = snapshotDir(root, runId)
  const manifest = JSON.parse(await readFile(path.join(dir, '_manifest.json'), 'utf8')) as string[]
  for (const file of manifest) {
    const target = resolveInside(root, file)
    if (!target) continue
    await writeFile(target, await readFile(path.join(dir, file), 'utf8'), 'utf8')
  }
  return manifest
}

export async function snapshotExists(root: string, runId: string): Promise<boolean> {
  try {
    await readdir(snapshotDir(root, runId))
    return true
  } catch {
    return false
  }
}

export async function clearSnapshot(root: string, runId: string): Promise<void> {
  await rm(snapshotDir(root, runId), { recursive: true, force: true })
}
