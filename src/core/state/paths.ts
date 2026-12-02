/**
 * مكان حالة أخطبوط لكل مشروع: خارج مستودع المستخدم دائماً.
 * الفحص لا يكتب في شجرة العمل، ولا يثق بأي ملف حالة يجده داخل المستودع.
 */

import { realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { shortHash } from '../util/hash'

let configuredRoot: string | null = null

/** تضبطه العملية الرئيسية على مجلد userData عند الإقلاع. */
export function setStateRoot(dir: string): void {
  configuredRoot = path.resolve(dir)
}

export function stateRoot(): string {
  return configuredRoot ?? process.env.OCTOPUS_STATE_DIR ?? path.join(homedir(), '.octopus-state')
}

function canonical(root: string): string {
  try {
    return realpathSync.native(root)
  } catch {
    return path.resolve(root)
  }
}

/** مجلد حالة مشروع واحد، مفهرس ببصمة مساره الحقيقي. */
export function projectStateDir(projectRoot: string, base: string = stateRoot(), platform: NodeJS.Platform = process.platform): string {
  // realpath.native يعيد حالة الأحرف الفعلية؛ التصغير على ويندوز فقط لتباين حرف القرص.
  // لينكس وأحجام ماك الحساسة للحالة تحفظ Repo وrepo مشروعين مختلفين (P02).
  const slashed = canonical(projectRoot).replace(/\\/g, '/')
  const key = platform === 'win32' ? slashed.toLowerCase() : slashed
  return path.join(base, 'projects', shortHash(key).slice(0, 16))
}
