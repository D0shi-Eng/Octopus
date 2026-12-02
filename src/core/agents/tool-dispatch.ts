/** أدوات القراءة المتاحة للوكيل داخل جذر المشروع. */

import type { FileEntry } from '../domain/events'
import { matchGlob } from '../tools/glob'
import { readTextFile } from '../tools/inventory'
import { isSensitivePath } from '../tools/sensitive'
import { resolveInside } from '../util/path'
import { redactQuoted } from '../util/text'
import { UNTRUSTED_TOOL_NOTE, fenceUntrusted } from './untrusted'

export async function dispatchReadTool(
  name: string,
  args: Record<string, unknown>,
  root: string,
  files: FileEntry[],
  texts?: Map<string, string>
): Promise<unknown> {
  if (name === 'list_files') {
    const glob = typeof args.glob === 'string' ? args.glob.slice(0, 80) : ''
    let paths = files.filter((file) => file.zone === 'project').map((file) => file.path)
    if (glob) paths = paths.filter((file) => matchGlob(glob, file))
    return { total: paths.length, shown: paths.slice(0, 200), note: paths.length > 200 ? 'tool response lists 200 paths, not the whole tree' : 'complete' }
  }
  if (name === 'read_file') {
    const rel = typeof args.path === 'string' ? args.path : ''
    const abs = resolveInside(root, rel)
    if (!abs) return { error: 'مسار خارج المشروع' }
    // الفحص على المسار المحلول لا على النص الخام، حتى لا يمرّ «src/../.env» أو فاصل ويندوز.
    if (isSensitivePath(rel) || isSensitivePath(abs)) return { error: 'ملف حساس لا يُرسل إلى النموذج' }
    const text = await readTextFile(abs)
    if (text == null) return { error: 'تعذّرت القراءة أو الملف ثنائي' }
    const from = typeof args.offset === 'number' && args.offset > 0 ? Math.floor(args.offset) : 0
    const slice = text.slice(from, from + 12_000)
    const to = from + slice.length
    return {
      trust: UNTRUSTED_TOOL_NOTE,
      path: rel,
      totalCharacters: text.length,
      from,
      to,
      complete: to >= text.length,
      note: to >= text.length ? 'this response is the rest of the file' : 'this response is a slice; other characters were not included',
      text: fenceUntrusted(slice).text
    }
  }
  if (name === 'search') {
    const query = typeof args.query === 'string' ? args.query.slice(0, 80) : ''
    const regex = compileSearch(query)
    if (!regex) return { error: 'استعلام مرفوض' }
    const hits: Array<{ path: string; line: number; text: string }> = []
    for (const file of files) {
      if (file.sensitive || file.zone === 'dependency' || hits.length >= 20) continue
      // نص الجرد في الذاكرة أولاً بدل إعادة قراءة كل ملف من القرص في كل بحث.
      const text = texts?.get(file.path) ?? (await readTextFile(file.absPath))
      if (!text) continue
      for (const [index, line] of text.split('\n').entries()) {
        if (hits.length >= 20) break
        const window = line.slice(0, 180)
        regex.lastIndex = 0
        if (regex.test(window)) hits.push({ path: file.path, line: index + 1, text: redactQuoted(line.trim()).slice(0, 160) })
      }
    }
    return { trust: UNTRUSTED_TOOL_NOTE, hits, capped: hits.length >= 20 }
  }
  return { error: 'أداة غير متاحة في الفحص' }
}

/** يرفض الكمّيات المتداخلة التي تعلق الخيط. البحث يبقى على نافذة قصيرة من كل سطر. */
export function compileSearch(query: string): RegExp | null {
  if (query.length < 2 || query.length > 80) return null
  if (/(\([^)]*[+*{][^)]*\))\s*[+*{]/.test(query) || /[+*{]\s*[+*{]/.test(query)) return null
  // مجموعة بتناوب مُكمَّمة ((a|a)*) أو مرجع خلفي: تراجع أسّي محتمل.
  if (/\([^)]*\|[^)]*\)\s*[+*{?]/.test(query) || /\\[1-9]/.test(query)) return null
  const quantifiers = query.match(/[+*{]/g)?.length ?? 0
  if (quantifiers > 3) return null
  try {
    return new RegExp(query, 'i')
  } catch {
    return null
  }
}
