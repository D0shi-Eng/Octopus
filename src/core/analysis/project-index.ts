/**
 * فهرس وحدات المشروع للملخصات عبر الملفات: اسم الوحدة (اسم الملف دون امتداد، وهو اسم الصنف في Java)
 * ← أسطرها بلا تعليقات. الاسم المكرر في عائلة اللغة نفسها يُعدّ ملتبساً فلا يُستخدم.
 */

import path from 'node:path'
import { familyOf, stripComments, type LangFamily } from './lexer'

export interface ProjectIndex {
  /** أسطر الوحدة لاسم مؤهِّل في عائلة لغة، أو null إن كان الاسم ملتبساً أو غير موجود. */
  module(qualifier: string, family: LangFamily): string[] | null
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
  return {
    module(qualifier, family) {
      const key = `${family}\u0000${qualifier}`
      const entry = entries.get(key)
      if (!entry) return null
      if (!stripped.has(key)) stripped.set(key, stripComments(entry.text, entry.family))
      return stripped.get(key)!
    }
  }
}
