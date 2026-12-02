/** جرد كل ملف داخل المشروع. الحجم لا يُسقط ملفاً، والتجاهل المتبقي يُذكر صراحة. */

import { createReadStream, existsSync } from 'node:fs'
import { lstat, readdir, readFile, realpath, stat } from 'node:fs/promises'
import path from 'node:path'
import type { FileEntry } from '../domain/events'
import type { IgnoredPath } from '../domain/report'
import { isInside } from '../util/path'
import { toPosix } from '../util/text'
import { languageFromPath } from './languages'
import { isSensitivePath } from './sensitive'

const SKIP_DIRS = new Set(['.git', '.octopus'])
const DEPENDENCY_DIRS = new Set(['node_modules', 'vendor', 'bower_components', 'venv', '.venv', 'site-packages', 'dist-packages', '__pypackages__'])
/**
 * مخرجات بناء معروفة الأسماء: نسخ مولّدة من المصدر، فحصها يكرر النتائج ويضاعف الضجيج.
 * تُذكر في التغطية كمتجاهلة بسببها. لا يُعتمد على .gitignore هنا حتى لا يُخفى كود مزروع في مجلد متجاهل.
 */
const GENERATED_DIRS = new Set(['out', 'dist', 'release', 'release-next', 'coverage', '.next', '.nuxt', '.svelte-kit', 'target', '__pycache__', '.pytest_cache', '.mypy_cache', '.tox', '.turbo', '.parcel-cache'])
const GENERATED_FILE = /\.(?:min\.(?:js|css)|bundle\.js|map)$/i
const BINARY_EXT = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'ico', 'pdf', 'zip', 'wasm', 'woff', 'woff2', 'mp4', 'mp3',
  'exe', 'dll', 'so', 'dylib', 'class', 'jar', 'bin', 'dat', 'msi', 'scr', 'com', 'pyc', 'node'
])

export interface TextRead {
  ok: boolean
  bytes: number
  text: string | null
  reasonAr?: string
  reasonEn?: string
}

export interface Inventory {
  files: FileEntry[]
  ignored: IgnoredPath[]
  seen: number
}

export async function inventory(root: string): Promise<Inventory> {
  const rootReal = await realpath(root)
  if (!(await stat(rootReal)).isDirectory()) throw new Error('المسار ليس مجلداً')
  const files: FileEntry[] = []
  const ignored: IgnoredPath[] = []
  const seenReal = new Set<string>()
  await walk(rootReal, rootReal, 'project', seenReal, files, ignored)
  files.sort((a, b) => (a.zone === b.zone ? a.path.localeCompare(b.path) : a.zone === 'project' ? -1 : 1))
  return { files, ignored, seen: files.length }
}

export function isBinaryName(file: string): boolean {
  const ext = file.split('.').pop()?.toLowerCase() ?? ''
  return BINARY_EXT.has(ext)
}

/** يقرأ الملف كله. البايت الصفري يعني أنه ليس نصاً. */
export async function readProjectText(abs: string): Promise<TextRead> {
  try {
    // السقف في دالة القراءة المشتركة نفسها: لا مستهلك لاحق يعيد قراءة ملف استُبعد للحجم (S05).
    const size = (await stat(abs)).size
    if (size > TEXT_FILE_CAP_BYTES) {
      return {
        ok: false,
        bytes: 0,
        text: null,
        reasonAr: `تجاوز سقف حجم النص (${TEXT_FILE_CAP_BYTES} بايت) فلم يُقرأ.`,
        reasonEn: `Exceeded the text size cap (${TEXT_FILE_CAP_BYTES} bytes) and was not read.`
      }
    }
    const buffer = await readFile(abs)
    if (buffer.includes(0)) {
      return {
        ok: false,
        bytes: buffer.length,
        text: null,
        reasonAr: 'الملف يحوي بايتاً صفرياً، ففُحص كبيانات ثنائية.',
        reasonEn: 'The file contains a zero byte, so it was scanned as binary.'
      }
    }
    return { ok: true, bytes: buffer.length, text: buffer.toString('utf8') }
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'IO'
    return {
      ok: false,
      bytes: 0,
      text: null,
      reasonAr: `تعذّرت القراءة: ${detail}`,
      reasonEn: `Could not be read: ${detail}`
    }
  }
}

export async function readTextFile(abs: string): Promise<string | null> {
  const read = await readProjectText(abs)
  return read.ok ? read.text : null
}

/** يمر على كل بايت للبحث في ملف ثنائي دون تحميله كمصدر. */
export async function scanBinaryBytes(
  abs: string,
  onChunk: (chunk: Buffer, offset: number) => void
): Promise<{ bytes: number; sha256: string; header: Buffer } | { error: string }> {
  const { createHash } = await import('node:crypto')
  const hash = createHash('sha256')
  let bytes = 0
  let header = Buffer.alloc(0)
  try {
    await new Promise<void>((resolve, reject) => {
      const stream = createReadStream(abs)
      stream.on('data', (chunk: Buffer | string) => {
        const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk
        if (header.length < 16) header = Buffer.concat([header, buf]).subarray(0, 16)
        hash.update(buf)
        onChunk(buf, bytes)
        bytes += buf.length
      })
      stream.on('error', reject)
      stream.on('end', () => resolve())
    })
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'IO' }
  }
  return { bytes, sha256: hash.digest('hex'), header }
}

/** سقف ثابت لحجم الملف النصي الواحد: يمنع استنزاف الذاكرة بملف مولَّد أو معادٍ. */
export const TEXT_FILE_CAP_BYTES = 8 * 1024 * 1024

/** سقف عدد الملفات المجرودة: يمنع استنزاف الذاكرة بمشروع ضخم أو مولَّد. */
export const MAX_INVENTORY_ENTRIES = 50_000

async function walk(
  rootReal: string,
  current: string,
  zone: FileEntry['zone'],
  seenReal: Set<string>,
  files: FileEntry[],
  ignored: IgnoredPath[]
): Promise<void> {
  const entries = await readdir(current, { withFileTypes: true })
  for (const entry of entries) {
    const abs = path.join(current, entry.name)
    const rel = toPosix(path.relative(rootReal, abs))
    if (!rel) continue
    if (files.length >= MAX_INVENTORY_ENTRIES) {
      // سقف صريح لعدد الملفات: سجل واحد يسمّي نقطة التوقف بدل سجل لكل ملف متبقٍّ.
      if (!ignored.some((item) => item.reasonEn.startsWith('Exceeded the file count cap'))) {
        ignored.push({ path: rel, reasonAr: `تجاوز سقف عدد الملفات (${MAX_INVENTORY_ENTRIES})؛ ما بعده لم يُجرد.`, reasonEn: `Exceeded the file count cap (${MAX_INVENTORY_ENTRIES}); the rest was not inventoried.` })
      }
      return
    }
    if (SKIP_DIRS.has(entry.name)) {
      ignored.push(skipReason(rel, entry.name))
      continue
    }
    if ((entry.isDirectory() && GENERATED_DIRS.has(entry.name)) || (entry.isFile() && GENERATED_FILE.test(entry.name))) {
      ignored.push({ path: rel, reasonAr: 'مخرجات بناء مولّدة، لا مصدر.', reasonEn: 'Generated build output, not source.' })
      continue
    }
    let info
    try {
      info = await lstat(abs)
    } catch (error) {
      ignored.push({
        path: rel,
        reasonAr: `تعذّر stat: ${error instanceof Error ? error.message : 'IO'}`,
        reasonEn: `stat failed: ${error instanceof Error ? error.message : 'IO'}`
      })
      continue
    }
    const nextZone = zone === 'dependency' || DEPENDENCY_DIRS.has(entry.name) || (entry.isDirectory() && vendoredRuntime(abs, entry.name)) ? 'dependency' : 'project'
    if (info.isSymbolicLink()) {
      let real: string
      try {
        real = await realpath(abs)
      } catch {
        ignored.push({ path: rel, reasonAr: 'رابط رمزي معطوب.', reasonEn: 'Broken symbolic link.' })
        continue
      }
      if (!isInside(rootReal, real) || seenReal.has(real)) {
        ignored.push({ path: rel, reasonAr: 'الرابط يخرج من مجلد المشروع.', reasonEn: 'The link points outside the project folder.' })
        continue
      }
      seenReal.add(real)
      const target = await stat(real)
      if (target.isDirectory()) await walk(rootReal, real, nextZone, seenReal, files, ignored)
      else if (target.isFile()) pushFile(files, real, toPosix(path.relative(rootReal, real)), target.size, nextZone)
      continue
    }
    if (info.isDirectory()) await walk(rootReal, abs, nextZone, seenReal, files, ignored)
    else if (info.isFile()) pushFile(files, abs, rel, info.size, zone === 'dependency' || parentIsDependency(rel) ? 'dependency' : 'project')
  }
}

/**
 * نسخة مضمّنة من مكتبة Python القياسية (runtimes/python/Lib، lib/python3.12): مكتبة لا شيفرة مشروع.
 * التوقيع ملفات المكتبة نفسها، لا الاسم وحده؛ مجلد lib عادي في المشروع يبقى مشروعاً.
 */
function vendoredRuntime(abs: string, name: string): boolean {
  if (!/^(?:Lib|lib|python3\.\d+)$/.test(name)) return false
  return ['os.py', 'site.py', 'abc.py'].every((file) => existsSync(path.join(abs, file)))
}

function parentIsDependency(rel: string): boolean {
  return rel.split('/').some((part) => DEPENDENCY_DIRS.has(part))
}

function pushFile(files: FileEntry[], abs: string, rel: string, size: number, zone: FileEntry['zone']): void {
  files.push({
    path: rel,
    absPath: abs,
    size,
    language: languageFromPath(rel),
    sensitive: isSensitivePath(rel),
    kind: isBinaryName(rel) ? 'binary' : 'text',
    zone
  })
}

function skipReason(rel: string, name: string): IgnoredPath {
  if (name === '.git') {
    return { path: rel, reasonAr: 'بيانات git الداخلية ليست مصدر المشروع.', reasonEn: 'Git internals are not project source.' }
  }
  return { path: rel, reasonAr: 'ذاكرة أخطبوط المحلية ليست مصدر المشروع.', reasonEn: 'Octopus local memory is not project source.' }
}
