/** احتواء المسارات بعد حل الروابط الرمزية. الرابط الذي يخرج من الجذر يُرفض. */

import { lstatSync, realpathSync } from 'node:fs'
import path from 'node:path'

export function isInside(rootReal: string, candidate: string): boolean {
  const relative = path.relative(path.resolve(rootReal), path.resolve(candidate))
  if (relative === '') return true
  // اسم يبدأ بنقطتين داخل الجذر ليس خروجاً. الخروج هو «..» أو «../».
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return false
  return true
}

/** جذر مشروع حقيقي. يعيد null إن لم يكن مجلداً. */
export function realRoot(root: string): string | null {
  if (!root || root.includes('\0')) return null
  try {
    const real = realpathSync(root)
    if (!lstatSync(real).isDirectory()) return null
    return real
  } catch {
    return null
  }
}

export function resolveInside(root: string, rel: string): string | null {
  if (!rel || rel.includes('\0')) return null
  const base = realRoot(root)
  if (!base) return null
  const abs = path.resolve(base, rel)
  if (!isInside(base, abs)) return null
  try {
    const real = realpathSync(abs)
    return isInside(base, real) ? real : null
  } catch {
    const parent = path.dirname(abs)
    try {
      const parentReal = realpathSync(parent)
      if (!isInside(base, parentReal)) return null
      const joined = path.join(parentReal, path.basename(abs))
      return isInside(base, joined) ? joined : null
    } catch {
      return null
    }
  }
}
