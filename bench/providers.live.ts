/**
 * اختبار اتصال حقيقي (لا محاكاة) لكل مزوّد متاح على هذا الجهاز، عبر كود التطبيق نفسه:
 * دور التحليل (JSON نتائج)، دور الإصلاح (استشارة)، دور التحقق (المدقق المعاكس باقتباس حرفي)،
 * واستدعاء الأدوات حيث يدعمه المزوّد، ومعالجة الأخطاء. المزوّد بلا مفتاح/جلسة يُسجَّل NOT_TESTED.
 * التشغيل: npm run providers:live
 */
import { writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { expect, it } from 'vitest'
import { detectInstalledClis } from '@core/cli/system-probe'
import { createCliProvider } from '@core/cli/provider'
import { specByProviderId } from '@core/cli/specs'
import { createProvider } from '@core/providers/factory'
import { collectCompletion } from '@core/providers/collect'
import { findingsFromText } from '@core/agents/parse-findings'
import { consultRole } from '@core/orchestrator/role-consult'
import { parseVote } from '@core/verify/model-verifier'
import { runLlmAgent } from '@core/agents/llm-runner'
import { RunGuard } from '@core/guards/run-guard'
import { mergeLimits } from '@core/domain/limits'
import type { LlmProvider } from '@core/providers/types'
import type { AgentDefinition } from '@core/domain/agent'

const CODE = 'export function run(code) {\n  return eval(code)\n}\n'
type Row = { provider: string; model: string; check: string; status: 'PASS' | 'FAIL' | 'NOT_TESTED'; ms?: number; detail: string }
const rows: Row[] = []

async function timed<T>(fn: () => Promise<T>): Promise<[T, number]> {
  const start = performance.now()
  const value = await fn()
  return [value, Math.round(performance.now() - start)]
}

async function roles(name: string, provider: LlmProvider, model: string): Promise<void> {
  // التحليل: يجب أن يعيد JSON صالحاً يحوي نتيجة على الملف المعروف.
  const [analysis, ms1] = await timed(() => collectCompletion(provider, {
    model, maxTokens: 400, temperature: 0,
    messages: [
      { role: 'system', content: 'You are a security reviewer. Reply with JSON only: {"findings":[{"severity":"high","title":"","explanation":"","suggestion":"","file":"src/a.js","line":2,"ruleId":""}]}' },
      { role: 'user', content: `FILE src/a.js\n${CODE}` }
    ]
  }))
  const parsed = findingsFromText('live', analysis.text, new Set(['src/a.js']))
  rows.push({ provider: name, model, check: 'analyze', status: parsed.length ? 'PASS' : 'FAIL', ms: ms1, detail: parsed.length ? `${parsed.length} finding(s), line ${parsed[0].line}` : `no parsable finding: ${analysis.finishReason} ${analysis.text.slice(0, 120)}` })
  // الإصلاح: استشارة دور الإصلاح كما يستخدمها التطبيق.
  const [fix, ms2] = await timed(() => consultRole(provider, model, 'fix', ['src/a.js: Code injection (js-eval)\n- return eval(code)\n+ return JSON.parse(code)']))
  rows.push({ provider: name, model, check: 'fix-role', status: fix ? 'PASS' : 'FAIL', ms: ms2, detail: (fix ?? 'no answer').slice(0, 120) })
  // التحقق: المدقق المعاكس؛ الصوت يُقبل فقط باقتباس حرفي.
  const [verify, ms3] = await timed(() => collectCompletion(provider, {
    model, maxTokens: 300, temperature: 0,
    messages: [
      { role: 'system', content: 'You are an independent security reviewer. Try to REFUTE the claim. Answer JSON only: {"verdict":"supported"|"refuted","sink_quote":"exact code","reason":"one sentence"}' },
      { role: 'user', content: `Claim: code-injection at src/a.js:2.\n<code>\n1: export function run(code) {\n2:   return eval(code)\n3: }\n</code>` }
    ]
  }))
  const vote = parseVote({ file: 'src/a.js', line: 2, cls: 'code-injection' }, CODE, verify.text)
  rows.push({ provider: name, model, check: 'verify-role', status: vote ? 'PASS' : 'FAIL', ms: ms3, detail: vote ? `${vote.verdict} with a verbatim quote` : `vote dropped (no valid verbatim quote): ${verify.text.slice(0, 120)}` })
}

it('live providers', async () => {
  const clis = await detectInstalledClis()
  for (const report of clis) {
    const spec = specByProviderId(report.providerId)
    if (!spec || !report.path || !report.selectable) {
      rows.push({ provider: report.providerId, model: '-', check: 'session', status: 'NOT_TESTED', detail: `state=${report.state}${report.selectable ? '' : ', not selectable'}` })
      continue
    }
    const model = report.models?.[0] ?? spec.defaultModel ?? ''
    const provider = createCliProvider(spec, report.path, model, { timeoutMs: 180_000 })
    try {
      await roles(report.providerId, provider, model || provider.defaultModel)
    } catch (error) {
      rows.push({ provider: report.providerId, model, check: 'roles', status: 'FAIL', detail: String(error).slice(0, 160) })
    }
  }

  // Ollama: اكتشاف ديناميكي + أدوار + استدعاء أدوات + أخطاء.
  const tags = await fetch('http://127.0.0.1:11434/api/tags').then((r) => r.json() as Promise<{ models: Array<{ name: string }> }>).catch(() => null)
  const local = tags?.models?.[0]?.name
  if (!local) rows.push({ provider: 'ollama', model: '-', check: 'session', status: 'NOT_TESTED', detail: 'Ollama not reachable or no model pulled' })
  else {
    const ollama = createProvider('ollama', { model: local })
    await roles('ollama', ollama, local)
    const agent = { id: 'live.tools', nameAr: 'أدوات', nameEn: 'Tools', domain: 'security', summaryAr: '', summaryEn: 'Find dangerous code.', languages: [], frameworks: [], globs: ['**/*.js'], tools: ['read_file', 'report_finding'], keywords: ['eval'], checklistAr: ['eval'], checklistEn: ['Use read_file then report_finding for eval.'], patterns: [], fixPrinciplesAr: [], fixPrinciplesEn: [], priority: 1, core: false } as AgentDefinition
    const guard = new RunGuard(mergeLimits({ maxTokens: 50_000 }))
    guard.start()
    const root = path.join(process.cwd(), 'examples', 'vulnerable-shop')
    const file = { path: 'src/auth.js', absPath: path.join(root, 'src', 'auth.js'), size: 120, language: 'javascript', sensitive: false, kind: 'text' as const, zone: 'project' as const }
    const [tool, ms] = await timed(() => runLlmAgent({ agent, provider: ollama, model: local, root, files: [file], locale: 'en', guard, maxSteps: 3, maxFileBytes: 100_000 }))
    rows.push({ provider: 'ollama', model: local, check: 'tool-loop', status: tool.findings.length ? 'PASS' : 'FAIL', ms, detail: `${tool.findings.length} finding(s) via tool loop; tokens in/out ${tool.inputTokens}/${tool.outputTokens}${tool.note ? `; ${tool.note.slice(0, 80)}` : ''}` })
    const bad = await collectCompletion(createProvider('ollama', { model: 'no-such-model:0b' }), { model: 'no-such-model:0b', maxTokens: 8, messages: [{ role: 'user', content: 'hi' }] })
    rows.push({ provider: 'ollama', model: 'no-such-model:0b', check: 'error:bad-model', status: bad.finishReason === 'error' ? 'PASS' : 'FAIL', detail: `${bad.finishReason}: ${bad.text.slice(0, 100)}` })
  }
  const down = await collectCompletion(createProvider('openai-local', { model: 'x', baseUrl: 'http://127.0.0.1:9/v1' }), { model: 'x', maxTokens: 8, messages: [{ role: 'user', content: 'hi' }] })
  rows.push({ provider: 'openai-local', model: 'x', check: 'error:connection-refused', status: down.finishReason === 'error' || down.finishReason === 'timeout' ? 'PASS' : 'FAIL', detail: `${down.finishReason}: ${down.text.slice(0, 100)}` })
  const llama = await fetch('http://127.0.0.1:8080/v1/models').then((r) => r.ok).catch(() => false)
  rows.push({ provider: 'llama-server:8080', model: '-', check: 'session', status: llama ? 'PASS' : 'NOT_TESTED', detail: llama ? 'reachable' : 'not running on this machine' })

  for (const [id, env] of [['openai', 'OPENAI_API_KEY'], ['anthropic', 'ANTHROPIC_API_KEY'], ['gemini', 'GEMINI_API_KEY'], ['deepseek', 'DEEPSEEK_API_KEY'], ['xai', 'XAI_API_KEY'], ['qwen', 'DASHSCOPE_API_KEY'], ['zai', 'ZHIPU_API_KEY']]) {
    if (!process.env[env]) rows.push({ provider: id, model: '-', check: 'api-key', status: 'NOT_TESTED', detail: `no ${env} in this environment (app keychain not read by tests)` })
  }
  await mkdir(path.join('bench', 'results'), { recursive: true })
  await writeFile(path.join('bench', 'results', 'providers-live.json'), JSON.stringify({ at: new Date().toISOString(), rows }, null, 2))
  for (const row of rows) console.log('LIVE', row.status.padEnd(10), row.provider.padEnd(18), row.check.padEnd(24), row.model.slice(0, 26).padEnd(26), row.ms ?? '', row.detail)
  expect(rows.length).toBeGreaterThan(0)
}, 1_800_000)
