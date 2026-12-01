import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { loadCatalog } from '@core/agents/load-catalog'
import { selectAgents } from '@core/agents/select'

const root = path.join(process.cwd(), 'catalog', 'agents')

describe('الكتالوج', () => {
  it('يحمّل مئات الوكلاء بلا تكرار ويختار المناسب للمكدس', async () => {
    const { agents, errors } = await loadCatalog(root)
    expect(errors).toEqual([])
    expect(agents.length).toBeGreaterThanOrEqual(500)
    const ids = new Set(agents.map((agent) => agent.id))
    expect(ids.size).toBe(agents.length)
    expect(agents.every((agent) => agent.checklistAr.length > 0 && agent.checklistEn.length > 0)).toBe(true)

    const plan = selectAgents(agents, { languages: ['javascript'], frameworks: ['docker'], packageManagers: ['npm'], signals: [] }, 8)
    expect(plan.llm.length).toBeLessThanOrEqual(8)
    expect(plan.deterministic.some((agent) => agent.id === 'sec.secrets')).toBe(true)
    expect(plan.llm.some((agent) => agent.languages.includes('rust'))).toBe(false)
    expect(plan.deterministic.some((agent) => agent.id.startsWith('lang.rust.'))).toBe(false)
    expect(plan.deterministic.some((agent) => agent.id === 'lang.javascript.security')).toBe(true)
    expect(plan.deterministic.some((agent) => agent.id === 'sec.topic.xss')).toBe(true)
    expect(plan.deterministic.filter((agent) => agent.patterns?.length).length).toBeGreaterThan(40)
    const reactSecurity = agents.find((agent) => agent.id === 'fw.react.security')
    const reactPerformance = agents.find((agent) => agent.id === 'fw.react.performance')
    const reactReliability = agents.find((agent) => agent.id === 'fw.react.reliability')
    expect(reactSecurity?.checklistEn.join('\n')).not.toBe(reactPerformance?.checklistEn.join('\n'))
    expect(reactSecurity?.checklistEn.join('\n')).not.toBe(reactReliability?.checklistEn.join('\n'))
    const copied = agents.filter((agent) => agent.id.startsWith('lang.') && agent.checklistEn.some((item) => /[\u0600-\u06FF]/.test(item)))
    expect(copied).toEqual([])
    const secret = agents.find((agent) => agent.id === 'sec.secrets')
    const pattern = secret?.patterns?.find((item) => item.id === 'hardcoded-secret-node')
    expect(pattern).toBeTruthy()
    expect(new RegExp(pattern!.regex, pattern!.flags).test('export const apiKey = "sk-live-EXAMPLEKEY123456";')).toBe(true)
    expect(new RegExp(pattern!.regex, pattern!.flags).test('export const name = "octopus";')).toBe(false)
  })
})
