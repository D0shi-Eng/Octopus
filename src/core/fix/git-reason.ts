/** نص سبب النسخة الاحتياطية. بلا اعتماد على نظام الملفات حتى تستورده الواجهة. */

export type GitBackupReason = 'not-a-repo' | 'parent-repo' | 'dirty' | 'branch-failed' | 'not-started'

export function gitReasonText(reason: GitBackupReason | undefined, locale: 'ar' | 'en'): string | null {
  if (!reason) return null
  const copy: Record<GitBackupReason, { ar: string; en: string }> = {
    'not-a-repo': { ar: 'المجلد ليس مستودع git', en: 'This folder is not a git repository' },
    'parent-repo': {
      ar: 'المستودع أوسع من مجلد المشروع، استُخدمت نسخة احتياطية',
      en: 'The git root is wider than this folder, so a backup copy was used'
    },
    dirty: { ar: 'شجرة العمل غير نظيفة', en: 'The working tree is not clean' },
    'branch-failed': { ar: 'تعذّر إنشاء الفرع', en: 'The fix branch could not be created' },
    'not-started': { ar: 'لم تبدأ الجلسة', en: 'The session has not started' }
  }
  return copy[reason][locale]
}
