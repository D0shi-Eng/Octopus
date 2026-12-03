/**
 * فهرس وحدات المشروع للملخصات عبر الملفات: اسم الوحدة (اسم الملف دون امتداد، وهو اسم الصنف في Java)
 * ← أسطرها بلا تعليقات. الاسم المكرر في عائلة اللغة نفسها يُعدّ ملتبساً فلا يُستخدم.
 */

import path from 'node:path'
import { familyOf, stripComments, type LangFamily } from './lexer'

export interface ProjectIndex {
  /** أسطر الوحدة لاسم مؤهِّل في عائلة لغة، أو null إن كان الاسم ملتبساً أو غير موجود. */
  module(qualifier: string, family: LangFamily): string[] | null
  /**
   * أسطر الوحدة التي ينتهي مسارها (بلا امتداد) بالمسار المعطى (lib/helpers)، إن كانت واحدة فقط.
   * يمنع ربط external.helpers بملف helpers محلي لا علاقة له (مراجعة Codex R6).
   */
  modulePath(suffix: string, family: LangFamily): string[] | null
}

export function buildProjectIndex(files: Map<string, string>): ProjectIndex {
  const entries = new Map<string, { text: string; family: LangFamily } | null>()
  for (const [file, text] of files) {
    const family = familyOf(file)
    if (family === 'other' || family === 'sh' || family === 'env' || family === 'docker') continue
    const key = `${family}\u0000${path.basename(file).replace(/\.[^.]+$/, '')}`
    entries.set(key, entries.has(key) ? null : { text, family })
  }
  const stripped = new Map<string, string[]>()
  // مُفهرس باسم الملف الأخير (helpers، أو اسم المجلد لـ index/__init__): كل بحث يقارن مرشحي اسمه فقط (مراجعة Codex S12).
  const byBase = new Map<string, Array<{ path: string; text: string; family: LangFamily }>>()
  for (const [file, text] of files) {
    const entry = { path: file.split(path.sep).join('/').replace(/\.[^./]+$/, ''), text, family: familyOf(file) }
    const segments = entry.path.split('/')
    const last = segments[segments.length - 1]
    const base = (last === 'index' || last === '__init__') && segments.length > 1 ? segments[segments.length - 2] : last
    byBase.set(base, [...(byBase.get(base) ?? []), entry])
  }
  const pathCache = new Map<string, string[] | null>()
  return {
    modulePath(suffix, family) {
      const key = `${family}\u0000${suffix}`
      if (pathCache.has(key)) return pathCache.get(key)!
      const clean = suffix.replace(/^\/+|\/+$/g, '')
      const hits = clean ? (byBase.get(clean.split('/').pop() ?? '') ?? []).filter((entry) => entry.family === family && (entry.path === clean || entry.path.endsWith(`/${clean}`) || entry.path === `${clean}/index` || entry.path.endsWith(`/${clean}/index`) || entry.path.endsWith(`/${clean}/__init__`))) : []
      const value = hits.length === 1 ? stripComments(hits[0].text, family) : null
      pathCache.set(key, value)
      return value
    },
    module(qualifier, family) {
      const key = `${family}\u0000${qualifier}`
      const entry = entries.get(key)
      if (!entry) return null
      if (!stripped.has(key)) stripped.set(key, stripComments(entry.text, entry.family))
      return stripped.get(key)!
    }
  }
}
