/** سياق المحادثة. لا يدّعي أن المشروع سليم ولا أن الإغلاق حذف العيب. */

export interface ChatFindingRef {
  fingerprint: string
  severity: string
  file: string
  line: number | null
  ruleId: string
  title: string
  safePatch: boolean
}

/** يضع الملاحظة المطلوبة أولاً. إن قُصّت القائمة يُذكر العدد المستبعد صراحة. */
export function buildChatContext(findings: ChatFindingRef[], focus: string | null, maxChars = 12_000): { text: string; included: number; omitted: number; focusIncluded: boolean } {
  const focused = focus ? findings.find((item) => item.fingerprint === focus) : undefined
  const ordered = focused ? [focused, ...findings.filter((item) => item !== focused)] : findings
  const lines: string[] = []
  let included = 0
  for (const item of ordered) {
    const tag = focused && item === focused ? 'FOCUS' : 'ITEM'
    const line = `${tag} ${item.fingerprint} ${item.severity} ${item.file || 'project'}:${item.line ?? ''} ${item.ruleId} patch=${item.safePatch} ${item.title}`
    const next = lines.concat(line).join('\n')
    if (lines.length > 0 && next.length > maxChars - 160) break
    lines.push(line)
    included++
  }
  const omitted = Math.max(0, findings.length - included)
  if (omitted > 0) lines.push(`OMITTED ${omitted} findings were not included in this message.`)
  return { text: lines.join('\n'), included, omitted, focusIncluded: Boolean(focused && included > 0 && lines[0]?.startsWith('FOCUS')) }
}

/** يضم مهارة الكود النظيف إلى مقتطف الأمن. الوكيل لا يستلم المنهج الأمني كله. */
export function agentSkillText(cleanCode: string, securityExcerpt: string): string {
  const parts = []
  if (cleanCode.trim()) parts.push(`Clean-code principles. These are general. They are not a guide for every language.\n${cleanCode.trim()}`)
  if (securityExcerpt.trim()) parts.push(`Security skill excerpt:\n${securityExcerpt.trim()}`)
  return parts.join('\n\n')
}

export type ChatEffort = 'low' | 'medium' | 'high' | 'max'

export function normalizeEffort(value: unknown): ChatEffort {
  return value === 'low' || value === 'high' || value === 'max' ? value : 'medium'
}

export function chatSystemPrompt(locale: 'ar' | 'en', reportContext: string, cleanCode: string, effort: ChatEffort = 'medium'): string {
  const rules = locale === 'ar'
    ? [
        'أنت مساعد داخل أخطبوط عن المشروع المفحوص فقط.',
        'لا تقل إن المشروع سليم ولا إن العيوب صفر.',
        'لا تخترع ملفاً أو ثغرة أو اسم فيروس.',
        'الإصلاح الآلي يطبّق فرقاً صغيراً قبله المستخدم فقط. ما لا رقعة آمنة له يبقى يدوياً.',
        'إغلاق ملاحظة يسجّل قرار مراجعة في ذاكرة المشروع ولا يحذف السطر من الملف.',
        'السطر الذي يبدأ بـ FOCUS هو الملاحظة التي سأل عنها المستخدم. سطر OMITTED يعني أن تلك الملاحظات لم تُعرض عليك.',
        effortLine('ar', effort)
      ]
    : [
        'You assist inside Octopus about the scanned project only.',
        'Do not say the project is clean or that zero defects remain.',
        'Do not invent a file, a vulnerability, or a virus name.',
        'An automatic fix applies only a small diff the user accepted. Anything without a safe patch stays manual.',
        'Closing a finding records a review decision in project memory. It does not delete the line from the file.',
        'A line starting with FOCUS is the finding the user asked about. An OMITTED line means those findings were not shown to you.',
        effortLine('en', effort)
      ]
  return [...rules, '', cleanCode, '', reportContext].join('\n')
}

function effortLine(locale: 'ar' | 'en', effort: ChatEffort): string {
  const depth = {
    low: ['أجب بفقرة قصيرة: الملاحظة، وهل لها رقعة آمنة.', 'Answer in one short paragraph: the finding, and whether a safe patch exists.'],
    medium: ['اشرح الملاحظة وخطوات الإصلاح دون تطبيق أي فرق.', 'Explain the finding and the fix steps. Do not apply a diff.'],
    high: ['اذكر الملف والسطر، وما تغيّره الرقعة الآمنة، وما يبقى يدوياً.', 'Name the file and line, what a safe patch would change, and what stays manual.'],
    max: ['اسرد القبول ثم التطبيق ثم التحقق ثم التراجع، وقل إن المحادثة لا تكتب الملف.', 'Walk accept, apply, verify, then rollback. Say that chat does not write the file.']
  }[effort]
  return locale === 'ar' ? `الجهد ${effort}. ${depth[0]}` : `Effort ${effort}. ${depth[1]}`
}

export function localChatReply(locale: 'ar' | 'en'): string {
  return locale === 'ar'
    ? 'لا يوجد نموذج أو جلسة متصلة. قواعد الفحص المحلية تعمل، لكن هذه المحادثة لا تتحدث باسم نموذج. الإصلاح: من شاشة الإصلاح تُقبل الرقع الآمنة فقط ثم تُطبَّق ويمكن التراجع عنها. الإغلاق: يسجّل أنك راجعت الملاحظة، والعيب يبقى في الملف إلى أن تُغيّره.'
    : 'No model or CLI session is connected. Local scan rules still run, but this chat is not speaking as a model. Fix: on the Fix screen, accept only safe patches, apply them, and roll them back if needed. Close: records that you reviewed the finding. The defect stays in the file until the code changes.'
}
