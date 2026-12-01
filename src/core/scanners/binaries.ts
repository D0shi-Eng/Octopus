/** فحص الملفات الثنائية بالدليل: ترويسة وتجزئة ونص مضمّن. بلا أسماء فيروسات مخترعة. */

import type { FileEntry } from '../domain/events'
import type { Finding } from '../domain/finding'
import { withLocale } from '../domain/present'
import { scanBinaryBytes } from '../tools/inventory'
import { shortHash } from '../util/hash'

const EXEC = new Set(['exe', 'dll', 'scr', 'com', 'msi', 'bat', 'cmd', 'ps1', 'so', 'dylib'])
const MARKERS = ['eval(', 'powershell', '<script', '<?php', 'cmd.exe']

export async function scanBinary(file: FileEntry, locale: 'ar' | 'en'): Promise<{ findings: Finding[]; bytes: number; sha256?: string; error?: string }> {
  const markers: Array<{ marker: string; offset: number }> = []
  let carry = ''
  const scanned = await scanBinaryBytes(file.absPath, (chunk, offset) => {
    const text = carry + chunk.toString('latin1')
    for (const marker of MARKERS) {
      const at = text.indexOf(marker)
      if (at >= 0 && markers.length < 5) markers.push({ marker, offset: offset - carry.length + at })
    }
    carry = text.slice(-24)
  })
  if ('error' in scanned) return { findings: [], bytes: 0, error: scanned.error }
  const header = magic(scanned.header)
  const findings: Finding[] = []
  const ext = file.path.split('.').pop()?.toLowerCase() ?? ''
  if (file.zone === 'project' && EXEC.has(ext)) {
    findings.push(evidence(file, locale, 'unexpected-executable', 'high', {
      titleAr: 'ملف تنفيذي داخل المشروع',
      titleEn: 'Executable file inside the project',
      explanationAr: `الامتداد .${ext} والترويسة ${header} والتجزئة sha256 ${scanned.sha256}. هذا وصف للملف، لا اسم فيروس.`,
      explanationEn: `Extension .${ext}, header ${header}, sha256 ${scanned.sha256}. This describes the file, not a virus name.`,
      suggestionAr: 'احذف الملف إن لم يكن جزءاً مقصوداً من المشروع، وإلا فبرّر وجوده.',
      suggestionEn: 'Remove the file if it is not an intentional part of the project, or document why it is there.'
    }))
  }
  const textish = new Set(['js', 'mjs', 'cjs', 'ts', 'tsx', 'json', 'html', 'htm', 'css', 'md', 'txt', 'py', 'map', 'svg'])
  if ((textish.has(ext) || ext === 'png' || ext === 'jpg' || ext === 'jpeg' || ext === 'gif' || ext === 'webp' || ext === 'zip' || ext === 'wasm') && (header === 'MZ' || header === 'ELF' || header === 'Mach-O')) {
    findings.push(evidence(file, locale, 'magic-mismatch', 'high', {
      titleAr: 'محتوى الملف لا يطابق امتداده',
      titleEn: 'File content does not match its extension',
      explanationAr: `الامتداد .${ext} بينما الترويسة ${header}. sha256 ${scanned.sha256}.`,
      explanationEn: `Extension .${ext} but the header is ${header}. sha256 ${scanned.sha256}.`,
      suggestionAr: 'لا تفتح الملف حتى يُراجع. الامتداد لا يصف المحتوى.',
      suggestionEn: 'Do not open the file until it is reviewed. The extension does not describe the content.'
    }))
  }
  for (const hit of markers) {
    findings.push(evidence(file, locale, `embedded-${hit.marker}`, 'medium', {
      titleAr: 'نص يشبه سكربتاً داخل ملف ثنائي',
      titleEn: 'Script-like text inside a binary file',
      explanationAr: `وُجد «${hit.marker}» عند الإزاحة ${hit.offset}. sha256 ${scanned.sha256}. لم يُسمَّ فيروس.`,
      explanationEn: `Found "${hit.marker}" at offset ${hit.offset}. sha256 ${scanned.sha256}. No virus was named.`,
      suggestionAr: 'راجع هذا الموضع. وجود النص ليس حكماً بأن الملف خبيث.',
      suggestionEn: 'Review this offset. The text is not a verdict that the file is malicious.'
    }))
  }
  return { findings, bytes: scanned.bytes, sha256: scanned.sha256 }
}

function evidence(
  file: FileEntry,
  locale: 'ar' | 'en',
  ruleId: string,
  severity: Finding['severity'],
  copy: Parameters<typeof withLocale>[1]
): Finding {
  const fingerprint = shortHash(`${file.path}:${ruleId}`)
  return {
    id: `b_${fingerprint.slice(0, 10)}`,
    agentId: 'binary.scan',
    ruleId,
    severity,
    ...withLocale(locale, copy),
    file: file.path,
    confidence: 'medium',
    fingerprint
  }
}

function magic(header: Buffer): string {
  if (header.length >= 2 && header[0] === 0x4d && header[1] === 0x5a) return 'MZ'
  if (header.length >= 4 && header[0] === 0x7f && header[1] === 0x45 && header[2] === 0x4c && header[3] === 0x46) return 'ELF'
  if (header.length >= 4 && header[0] === 0xcf && header[1] === 0xfa && header[2] === 0xed && header[3] === 0xfe) return 'Mach-O'
  if (header.length >= 4 && header[0] === 0xfe && header[1] === 0xed && header[2] === 0xfa && header[3] === 0xcf) return 'Mach-O'
  if (header.length >= 8 && header[0] === 0x89 && header[1] === 0x50 && header[2] === 0x4e && header[3] === 0x47) return 'PNG'
  if (header.length >= 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) return 'JPEG'
  if (header.length >= 4 && header[0] === 0x50 && header[1] === 0x4b && (header[2] === 0x03 || header[2] === 0x05 || header[2] === 0x07)) return 'ZIP'
  if (header.length >= 4 && header.toString('utf8', 0, 4) === '%PDF') return 'PDF'
  if (header.length >= 4 && header[0] === 0x00 && header[1] === 0x61 && header[2] === 0x73 && header[3] === 0x6d) return 'WASM'
  const hex = header.subarray(0, 8).toString('hex')
  return hex || 'empty'
}
