/**
 * نسخة من الملفات قبل الكتابة حتى يبقى التراجع كاملاً، مع بصمة كل ملف:
 * لا يُكتب فوق ملف تغيّر خارج أخطبوط بعد اللقطة (تعديل المستخدم أو أداة أخرى).
 */

import { createHash, randomBytes } from 'node:crypto'
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { resolveInside } from '../util/path'
import { projectStateDir } from '../state/paths'

interface Manifest {
  files: string[]
  /** بصمة المحتوى الأصلي لحظة اللقطة. */
  original: Record<string, string>
  /** بصمة آخر محتوى كتبه أخطبوط لكل ملف. */
  written: Record<string, string>
}

export class SnapshotConflictError extends Error {
  constructor(readonly files: string[]) {
    super(`تغيّرت ملفات خارج أخطبوط بعد اللقطة، أُوقفت الكتابة: ${files.join(', ')}`)
    this.name = 'SnapshotConflictError'
  }
}

const digest = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex')

export function snapshotDir(root: string, runId: string): string {
  return path.join(projectStateDir(root), 'snapshots', runId.replace(/[^\w-]/g, ''))
}

async function readManifest(dir: string): Promise<Manifest> {
  const raw = JSON.parse(await readFile(path.join(dir, '_manifest.json'), 'utf8')) as Manifest | string[]
  return Array.isArray(raw) ? { files: raw, original: {}, written: {} } : raw
}

async function writeManifest(dir: string, manifest: Manifest): Promise<void> {
  await writeFile(path.join(dir, '_manifest.json'), JSON.stringify(manifest), 'utf8')
}

export async function saveSnapshot(root: string, runId: string, relativeFiles: string[]): Promise<void> {
  const dir = snapshotDir(root, runId)
  await mkdir(dir, { recursive: true })
  const manifest: Manifest = { files: [...new Set(relativeFiles)], original: {}, written: {} }
  for (const file of manifest.files) {
    const source = resolveInside(root, file)
    if (!source) continue
    const target = path.join(dir, file)
    await mkdir(path.dirname(target), { recursive: true })
    const text = await readFile(source, 'utf8')
    await writeFile(target, text, 'utf8')
    manifest.original[file] = digest(text)
  }
  await writeManifest(dir, manifest)
}

async function currentDigest(root: string, file: string): Promise<string | null> {
  const abs = resolveInside(root, file)
  if (!abs) return null
  try {
    return digest(await readFile(abs, 'utf8'))
  } catch {
    return null
  }
}

/** كل ملف في اللقطة إما بمحتواه الأصلي أو بآخر ما كتبه أخطبوط؛ غير ذلك تعارض يوقف الكتابة. */
export async function assertUnchangedSinceSnapshot(root: string, runId: string): Promise<void> {
  const manifest = await readManifest(snapshotDir(root, runId))
  const conflicts: string[] = []
  for (const file of manifest.files) {
    const known = [manifest.original[file], manifest.written[file]].filter(Boolean)
    if (known.length === 0) continue
    const now = await currentDigest(root, file)
    if (now == null || !known.includes(now)) conflicts.push(file)
  }
  if (conflicts.length) throw new SnapshotConflictError(conflicts)
}

/**
 * كتابة ذرية مشروطة: تُكتب النسخة الجديدة إلى ملف مؤقت بجوار الهدف، ثم تُقرأ بصمة الهدف
 * لحظة الاستبدال، ويُستبدل بإعادة تسمية ذرية فقط إن طابقت إحدى البصمات المتوقعة.
 * تضيّق نافذة السباق من «مدة تطبيق الرقع كلها» إلى ما بين التحقق والاستبدال، ولا تترك ملفاً نصف مكتوب.
 */
export async function guardedWrite(abs: string, expected: string[], text: string): Promise<void> {
  const temp = `${abs}.octopus-${randomBytes(6).toString('hex')}.tmp`
  await writeFile(temp, text, { encoding: 'utf8', flag: 'wx' })
  try {
    let now: string | null = null
    try {
      now = digest(await readFile(abs, 'utf8'))
    } catch {
      now = null
    }
    if (now == null || !expected.includes(now)) throw new SnapshotConflictError([abs])
    await rename(temp, abs)
  } catch (error) {
    await rm(temp, { force: true })
    throw error
  }
}

export { digest as contentDigest }

/** يسجل بصمة ما كتبه أخطبوط حتى لا يُعدّ تعارضاً في الخطوة التالية. */
export async function recordWritten(root: string, runId: string, file: string, text: string): Promise<void> {
  const dir = snapshotDir(root, runId)
  const manifest = await readManifest(dir)
  manifest.written[file] = digest(text)
  await writeManifest(dir, manifest)
}

/** يعيد الملفات إلى أصلها بعد التحقق من غياب تعديل خارجي. لا يلمس ملفاً بمحتواه الأصلي أصلاً. */
export async function restoreSnapshot(root: string, runId: string): Promise<string[]> {
  const dir = snapshotDir(root, runId)
  await assertUnchangedSinceSnapshot(root, runId)
  const manifest = await readManifest(dir)
  for (const file of manifest.files) {
    const target = resolveInside(root, file)
    if (!target) continue
    const now = await currentDigest(root, file)
    if (manifest.original[file] && now === manifest.original[file]) continue
    const known = [manifest.original[file], manifest.written[file]].filter(Boolean)
    await guardedWrite(target, known.length ? known : [now ?? ''], await readFile(path.join(dir, file), 'utf8'))
  }
  manifest.written = {}
  await writeManifest(dir, manifest)
  return manifest.files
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
