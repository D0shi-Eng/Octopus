/**
 * نسخة من الملفات قبل الكتابة حتى يبقى التراجع كاملاً، مع بصمة كل ملف:
 * لا يُكتب فوق ملف تغيّر خارج أخطبوط بعد اللقطة (تعديل المستخدم أو أداة أخرى).
 */

import { createHash, randomBytes } from 'node:crypto'
import { constants as fsConstants } from 'node:fs'
import { chmod, copyFile, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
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
 * استبدال مشروط بلا نافذة صامتة (F01، ومراجعة Codex):
 * 1) يُنقل الأصل جانباً بإعادة تسمية ذرية؛ أي حفظ سابق لها يصبح داخل النسخة المنقولة.
 * 2) تُفحص بصمة المنقول؛ عدم التطابق يعيده ويُبلَّغ تعارض.
 * 3) يُنشأ الهدف بإنشاء حصري (COPYFILE_EXCL): إن أعاد محرّر إنشاءه بين الخطوتين يفشل الإنشاء ويبقى ملف المحرّر.
 * 4) إن تغيّر المنقول بعد الفحص (كتابة عبر مقبض مفتوح) يُحفظ نسخة تعارض بجوار الملف ولا يُحذف.
 * لا يضيع أي تعديل للمستخدم: إما يبقى في مكانه أو في نسخة تعارض مذكورة في الخطأ.
 */
export function guardedWrite(abs: string, expected: string[], text: string): Promise<void> {
  // كتابات أخطبوط على المسار نفسه متسلسلة داخل العملية؛ الحماية أدناه موجّهة للكاتبين الخارجيين.
  const key = path.resolve(abs).toLowerCase()
  const run = (writeQueue.get(key) ?? Promise.resolve()).catch(() => undefined).then(() => replaceIfUnchanged(abs, expected, text))
  writeQueue.set(key, run)
  return run.finally(() => {
    if (writeQueue.get(key) === run) writeQueue.delete(key)
  })
}

const writeQueue = new Map<string, Promise<void>>()

async function replaceIfUnchanged(abs: string, expected: string[], text: string): Promise<void> {
  const tag = randomBytes(6).toString('hex')
  const temp = `${abs}.octopus-${tag}.tmp`
  const aside = `${abs}.octopus-${tag}.orig`
  await writeFile(temp, text, { encoding: 'utf8', flag: 'wx' })
  try {
    try {
      await rename(abs, aside)
    } catch {
      throw new SnapshotConflictError([abs])
    }
    const before = digest(await readFile(aside, 'utf8'))
    if (!expected.includes(before)) {
      await putBack(aside, abs)
      throw new SnapshotConflictError([abs])
    }
    try {
      await copyFile(temp, abs, fsConstants.COPYFILE_EXCL)
    } catch {
      // أُعيد إنشاء الهدف أثناء العملية: يبقى كما كتبه صاحبه.
      await rm(aside, { force: true })
      throw new SnapshotConflictError([abs])
    }
    // الصلاحيات أفضل جهد منفصل: فشلها (كأن ينقل كاتب آخر الملف لحظياً) لا يعني أن الكتابة لم تتم.
    await stat(aside).then((info) => chmod(abs, info.mode)).catch(() => undefined)
    if (digest(await readFile(aside, 'utf8')) !== before) {
      const kept = `${abs}.octopus-conflict-${tag}`
      await rename(aside, kept)
      throw new SnapshotConflictError([abs, kept])
    }
    await rm(aside, { force: true })
  } finally {
    await rm(temp, { force: true })
  }
}

/** يعيد الأصل المنقول إلى مكانه دون الكتابة فوق ملف أُنشئ في الأثناء. */
async function putBack(aside: string, abs: string): Promise<void> {
  try {
    await copyFile(aside, abs, fsConstants.COPYFILE_EXCL)
    await rm(aside, { force: true })
  } catch {
    // الهدف موجود من جديد: يبقى المنقول نسخة تعارض بدل حذفه.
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
