import { describe, expect, it } from 'vitest'
import { gitReasonText } from '@core/fix/git-reason'

describe('سبب النسخة الاحتياطية', () => {
  it('يترجم غياب مستودع git حسب لغة الواجهة', () => {
    expect(gitReasonText('not-a-repo', 'en')).toBe('This folder is not a git repository')
    expect(gitReasonText('not-a-repo', 'ar')).toBe('المجلد ليس مستودع git')
    expect(gitReasonText('not-a-repo', 'en')).not.toMatch(/[\u0600-\u06FF]/)
  })
})