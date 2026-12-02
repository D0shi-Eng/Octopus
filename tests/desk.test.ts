import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { agentSkillText, buildChatContext, chatSystemPrompt, localChatReply } from '@core/chat/context'
import type { Finding } from '@core/domain/finding'
import { firstBusySeverity, groupByFile } from '@core/report/triage'

function finding(partial: Partial<Finding>): Finding {
  return {
    id: partial.id ?? '1',
    agentId: 'sec.secrets',
    ruleId: 'hardcoded-secret-node',
    severity: partial.severity ?? 'high',
    title: partial.title ?? 'secret',
    explanation: 'x',
    suggestion: 'y',
    file: partial.file,
    fingerprint: partial.fingerprint ?? 'fp',
    confidence: 'high'
  }
}

describe('ترتيب التقرير والمحادثة', () => {
  it('يبدأ بأعلى درجة فيها ملاحظات ويجمّع حسب الملف', () => {
    const findings = [finding({ id: 'a', severity: 'low', file: 'a.js' }), finding({ id: 'b', severity: 'critical', file: 'b.js' }), finding({ id: 'c', severity: 'critical', file: 'b.js' })]
    expect(firstBusySeverity(findings)).toBe('critical')
    expect(groupByFile(findings.filter((item) => item.severity === 'critical'))).toEqual([{ file: 'b.js', items: [findings[1], findings[2]] }])
    expect(firstBusySeverity([])).toBe('all')
  })

  it('لا يدّعي أن المشروع سليم في المحادثة', () => {
    const prompt = chatSystemPrompt('en', 'critical src/config.js', 'Keep changes small.', 'max')
    expect(prompt).toContain('Do not say the project is clean')
    expect(prompt).toContain('does not delete the line')
    expect(prompt).toContain('FOCUS')
    expect(prompt).toContain('Effort max')
    expect(prompt).toContain('OMITTED')
    expect(localChatReply('ar')).toContain('لا يوجد نموذج')
    expect(localChatReply('en')).not.toMatch(/zero defects|project is clean/i)
  })

  it('يبقي الملاحظة المطلوبة أولاً ويصرّح بما استُبعد', () => {
    const findings = Array.from({ length: 30 }, (_, index) => ({
      fingerprint: `f${String(index).padStart(2, '0')}`,
      severity: 'low',
      file: 'a.js',
      line: index + 1,
      ruleId: 'rule',
      title: 't'.repeat(80),
      safePatch: false
    }))
    const packed = buildChatContext(findings, 'f29', 500)
    expect(packed.text.startsWith('FOCUS')).toBe(true)
    expect(packed.text).toContain('f29')
    expect(packed.focusIncluded).toBe(true)
    expect(packed.omitted).toBeGreaterThan(0)
    expect(packed.text).toContain(`OMITTED ${packed.omitted}`)
    expect(packed.included + packed.omitted).toBe(30)
  })

  it('يمرر الكود النظيف مع مقتطف الأمن إلى الوكيل', () => {
    const text = agentSkillText('Name one responsibility.', 'Check auth boundaries.')
    expect(text).toContain('Name one responsibility.')
    expect(text).toContain('Check auth boundaries.')
    expect(text).toContain('not a guide for every language')
  })

  it('لا يربط المحادثة بحالة الصفحة ولا يحصر السياق في أول 24', () => {
    const chat = readFileSync('src/renderer/screens/chat.tsx', 'utf8')
    const store = readFileSync('src/renderer/state/store.tsx', 'utf8')
    const fixState = readFileSync('src/renderer/state/fix-slice.ts', 'utf8')
    const report = readFileSync('src/renderer/screens/report.tsx', 'utf8')
    const scan = readFileSync('src/core/orchestrator/phases/model-agents.ts', 'utf8')
    const ipc = readFileSync('src/main/ipc/handlers/memory.ts', 'utf8')
    expect(chat).toContain('محفوظة في ذاكرة هذا المشروع')
    expect(chat).not.toContain('useState<Turn')
    expect(store).toContain('setChatTurns')
    expect(store).toContain('memoryLayers')
    expect(ipc).toContain('persistChat')
    expect(report).toContain('store.askAbout(finding.fingerprint)')
    expect(scan).toContain("'clean-code', 'SKILL.md'")
    expect(scan).toContain('agentSkillText')
    expect(fixState).toContain('accepted[proposal.id] = false')
    expect(fixState).not.toContain("proposal.confidence === 'high'")
    expect(ipc).not.toContain('findings.slice(0, 24)')
    expect(ipc).not.toContain('context.slice(0, 6_000)')
  })
})