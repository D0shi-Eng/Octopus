/** يقرأ ملفات المشروع كلها ويفحص الثنائيات. التوقف يسمّي ما تبقّى. */

import type { FileEntry } from '../domain/events'
import type { Finding } from '../domain/finding'
import type { FileCoverage } from '../domain/report'
import { readProjectText, TEXT_FILE_CAP_BYTES } from '../tools/inventory'
import { scanBinary } from './binaries'

export { TEXT_FILE_CAP_BYTES }
/** ميزانية إجمالية لنصوص الجولة في الذاكرة؛ ما بعدها يُسمّى غير مقروء لا مفحوصاً (S05). */
export const TEXT_TOTAL_BUDGET_BYTES = 512 * 1024 * 1024

export interface CoverResult {
  texts: Map<string, string>
  files: FileCoverage[]
  binaryFindings: Finding[]
  unreadable: string[]
  unscanned: string[]
  unscannedCount: number
  binaries: number
  dependencyFiles: number
}

export async function coverInventory(
  entries: FileEntry[],
  locale: 'ar' | 'en',
  shouldStop: () => boolean
): Promise<CoverResult> {
  const texts = new Map<string, string>()
  const files: FileCoverage[] = []
  const binaryFindings: Finding[] = []
  const unreadable: string[] = []
  let binaries = 0
  let dependencyFiles = 0
  let loadedBytes = 0
  for (let index = 0; index < entries.length; index++) {
    if (shouldStop()) {
      const rest = entries.slice(index).map((file) => file.path)
      return { texts, files, binaryFindings, unreadable, unscanned: rest.slice(0, 40), unscannedCount: rest.length, binaries, dependencyFiles }
    }
    const file = entries[index]
    if (file.zone === 'dependency' && file.kind === 'text') {
      dependencyFiles++
      continue
    }
    if (file.kind === 'binary' || file.zone === 'dependency') {
      const scanned = await scanBinary(file, locale)
      binaries++
      if (file.zone === 'dependency') dependencyFiles++
      if (scanned.error) {
        unreadable.push(file.path)
        files.push({
          path: file.path,
          size: file.size,
          bytesScanned: 0,
          mode: 'unreadable',
          reasonAr: `تعذّرت القراءة: ${scanned.error}`,
          reasonEn: `Could not be read: ${scanned.error}`
        })
        continue
      }
      binaryFindings.push(...scanned.findings)
      files.push({
        path: file.path,
        size: file.size,
        bytesScanned: scanned.bytes,
        mode: 'binary',
        reasonAr: file.zone === 'dependency' ? 'فُحص كملف ثنائي داخل الاعتماديات، لا كنص مشروع.' : 'فُحص كملف ثنائي: ترويسة وتجزئة ونصوص مضمّنة.',
        reasonEn: file.zone === 'dependency' ? 'Scanned as a dependency binary, not as project source.' : 'Scanned as binary: header, hash, and embedded text.'
      })
      continue
    }
    if (file.size > TEXT_FILE_CAP_BYTES || loadedBytes + file.size > TEXT_TOTAL_BUDGET_BYTES) {
      // ملف نصي ضخم لا يُحمَّل في الذاكرة؛ يُسمّى في التغطية بدل ادعاء قراءته.
      unreadable.push(file.path)
      files.push({
        path: file.path,
        size: file.size,
        bytesScanned: 0,
        mode: 'unreadable',
        reasonAr: file.size > TEXT_FILE_CAP_BYTES ? `تجاوز سقف حجم النص (${TEXT_FILE_CAP_BYTES} بايت) فلم يُقرأ.` : 'تجاوز الميزانية الإجمالية لنصوص الجولة فلم يُقرأ.',
        reasonEn: file.size > TEXT_FILE_CAP_BYTES ? `Exceeded the text size cap (${TEXT_FILE_CAP_BYTES} bytes) and was not read.` : 'Exceeded the total text budget for this run and was not read.'
      })
      continue
    }
    const read = await readProjectText(file.absPath)
    if (!read.ok || read.text == null) {
      if (read.reasonEn?.includes('zero byte')) {
        const scanned = await scanBinary(file, locale)
        binaries++
        binaryFindings.push(...scanned.findings)
        files.push({
          path: file.path,
          size: file.size,
          bytesScanned: scanned.bytes || read.bytes,
          mode: 'binary',
          reasonAr: read.reasonAr,
          reasonEn: read.reasonEn
        })
        continue
      }
      unreadable.push(file.path)
      files.push({
        path: file.path,
        size: file.size,
        bytesScanned: read.bytes,
        mode: 'unreadable',
        reasonAr: read.reasonAr,
        reasonEn: read.reasonEn
      })
      continue
    }
    texts.set(file.path, read.text)
    loadedBytes += read.bytes
    files.push({
      path: file.path,
      size: file.size,
      bytesScanned: read.bytes,
      mode: read.bytes === file.size ? 'full-text' : 'unreadable',
      reasonAr: read.bytes === file.size ? 'قُرئ كل بايت.' : 'عدد البايتات المقروءة لا يساوي حجم الملف.',
      reasonEn: read.bytes === file.size ? 'Every byte was read.' : 'Bytes read did not equal the file size.'
    })
  }
  return { texts, files, binaryFindings, unreadable, unscanned: [], unscannedCount: 0, binaries, dependencyFiles }
}
