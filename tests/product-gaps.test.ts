import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { CLI_ARGV_PROMPT_MAX, deliverCliPrompt, specByProviderId, usableCliModel } from '@core/cli/specs'
import { filterChoices } from '@core/domain/severity'
import { PROVIDER_PRESETS } from '@core/providers/presets'
import { FOLDER_DIALOG_PROPERTIES } from '@core/tools/folder-dialog'
import { assessProjectFolder } from '@core/tools/project-shape'
import { applySharedModel } from '@shared/apply-model'
import { defaultSettings } from '@shared/settings'

describe('فجوات الواجهة والنموذج', () => {
  it('يعلّم كل درجات التصفية بما فيها الكل', () => {
    const all = filterChoices('all')
    expect(all.find((item) => item.id === 'all')?.active).toBe(true)
    expect(all.filter((item) => item.active)).toHaveLength(1)
    const critical = filterChoices('critical')
    expect(critical.find((item) => item.id === 'critical')?.active).toBe(true)
    expect(critical.find((item) => item.id === 'all')?.active).toBe(false)
    expect(critical.map((item) => item.id)).toEqual(['all', 'critical', 'high', 'medium', 'low', 'info'])
  })

  it('يعرض قائمة نماذج لكل مزوّد سحابي', () => {
    const anthropic = PROVIDER_PRESETS.find((item) => item.id === 'anthropic')
    const openai = PROVIDER_PRESETS.find((item) => item.id === 'openai')
    expect(anthropic?.models).toContain('claude-sonnet-5-5')
    expect(anthropic?.models).not.toContain('claude-3-5-haiku-latest')
    expect(openai?.models).toContain('gpt-6.1-sol')
    expect(openai?.defaultModel).toBe('gpt-6.1-sol')
    for (const preset of PROVIDER_PRESETS) {
      // المزوّدات المحلية تكتشف نماذجها من الخادم، فلا قائمة ثابتة.
      if (preset.id === 'openai-local' || preset.id === 'ollama') expect(preset.models).toEqual([])
      else expect(preset.models.length).toBeGreaterThan(0)
    }
  })

  it('يمرّر نموذج المستخدم إلى كلود وكودكس', () => {
    const claude = specByProviderId('cli:claude')
    const codex = specByProviderId('cli:codex')
    expect(claude).toBeTruthy()
    expect(codex).toBeTruthy()
    const claudePlan = claude!.promptArgs('sonnet')
    const codexPlan = codex!.promptArgs('gpt-6.1-sol')
    expect(claudePlan.stdin).toBe(true)
    expect(claudePlan.args).toEqual(expect.arrayContaining(['-p', '--model', 'sonnet']))
    expect(claudePlan.args.some((arg) => /Reply with one JSON|[\r\n]/.test(arg))).toBe(false)
    const delivered = deliverCliPrompt(claude!, 'sonnet', 'line1\nline2 secret')
    expect(delivered.stdin).toContain('line1\nline2 secret')
    expect(delivered.sentChars).toBe(delivered.sourceChars)
    expect(delivered.args).toEqual(claudePlan.args)
    const grok = specByProviderId('cli:grok')
    const long = `a\n`.repeat(CLI_ARGV_PROMPT_MAX)
    const cut = deliverCliPrompt(grok!, 'grok-4.7', long)
    expect(cut.stdin).toBeUndefined()
    expect(cut.sentChars).toBe(CLI_ARGV_PROMPT_MAX)
    expect(cut.sourceChars).toBeGreaterThan(cut.sentChars)
    expect(codexPlan.stdin).toBe(true)
    expect(codexPlan.args).toEqual(expect.arrayContaining(['exec', '--sandbox', 'read-only', '--model', 'gpt-6.1-sol', '-']))
    expect(usableCliModel(claude!, 'cli-session')).toBe('sonnet')
    expect(usableCliModel(codex!, 'gpt-6-luna')).toBe('gpt-6-luna')
  })

  it('يطلب حوار المجلدات فقط', () => {
    expect([...FOLDER_DIALOG_PROPERTIES]).toEqual(['openDirectory'])
    expect(FOLDER_DIALOG_PROPERTIES).not.toContain('openFile')
  })

  it('لا يمسح دورًا على مزوّد آخر عند تغيير النموذج', () => {
    const settings = defaultSettings()
    settings.providerId = 'anthropic'
    settings.model = 'claude-sonnet-5-5'
    settings.roles = {
      analyze: { providerId: 'anthropic', model: 'claude-sonnet-5-5' },
      fix: { providerId: 'openai', model: 'gpt-6.1-sol' },
      verify: { providerId: 'anthropic', model: 'claude-sonnet-5-5' }
    }
    const next = applySharedModel(settings, 'claude-opus-5-5')
    expect(next.roles.analyze.model).toBe('claude-opus-5-5')
    expect(next.roles.verify.model).toBe('claude-opus-5-5')
    expect(next.roles.fix).toEqual({ providerId: 'openai', model: 'gpt-6.1-sol' })
  })

  it('يرفض مجلدًا أبًا ويقبل مجلد مشروع', async () => {
    const parent = await mkdtemp(path.join(tmpdir(), 'oct-parent-'))
    const child = path.join(parent, 'MoorAI')
    await mkdir(child)
    await writeFile(path.join(child, 'package.json'), '{"name":"moor"}')
    const parentShape = await assessProjectFolder(parent)
    expect(parentShape.kind).toBe('parent')
    expect(parentShape.children).toContain('MoorAI')
    const project = await mkdtemp(path.join(tmpdir(), 'oct-proj-'))
    await writeFile(path.join(project, 'package.json'), '{"name":"app"}')
    expect((await assessProjectFolder(project)).kind).toBe('project')
    const empty = await mkdtemp(path.join(tmpdir(), 'oct-empty-'))
    expect((await assessProjectFolder(empty)).kind).toBe('empty')
  })
})
