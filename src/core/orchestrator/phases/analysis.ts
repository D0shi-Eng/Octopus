/**
 * مرحلة التحليل والتحقق: المحلل الدلالي، رسم الاستدعاءات، الكاشفات البنيوية،
 * المدقق النموذجي المعاكس، البوابة 4، ثم الحكم النهائي عبر البوابات.
 */

import type { FileEntry } from '../../domain/events'
import type { LlmProvider } from '../../providers/types'
import { analyzeFile, type SemanticFinding } from '../../analysis/semantic'
import { buildProjectIndex } from '../../analysis/project-index'
import { analyzeReach } from '../../analysis/callgraph'
import { analyzeTemplates } from '../../analysis/template-flow'
import { buildModels } from '../../analysis/syntax/project'
import { detectArchitecture } from '../../architecture/detectors'
import { archFindings } from '../../architecture/findings'
import { pocCases, runPoc } from '../../poc/runner'
import { FLOW } from '../../verify/classify'
import { runModelVerifier } from '../../verify/model-verifier'
import { semanticAsFindings, verifyFindings, type ExecutionEvidence, type ModelVote, type VerifyOutput } from '../../verify/pipeline'
import type { ScanRun } from '../scan-run'

export async function analyzeAndVerify(run: ScanRun, options: {
  root: string
  files: FileEntry[]
  texts: Map<string, string>
  provider: LlmProvider | null
  model?: string
  poc: boolean
}): Promise<VerifyOutput> {
  const { texts } = options
  run.emit({ type: 'phase', phase: 'verify' })

  // محرك مستقل عن أنماط الكتالوج: شاهد ثانٍ وتتبع تدفق داخل الدالة.
  const semantic: SemanticFinding[] = []
  const projectTexts = new Map(options.files.filter((file) => file.kind === 'text' && file.zone === 'project' && texts.has(file.path)).map((file) => [file.path, texts.get(file.path)!]))
  // فهرس الوحدات: ملخصات الدوال المستدعاة عبر الملفات.
  const project = buildProjectIndex(projectTexts)
  for (const [file, text] of projectTexts) semantic.push(...analyzeFile(file, text, project))
  // تدفق عبر الملفات من قيمة طلب إلى قالب يعرضها بلا تهريب.
  semantic.push(...analyzeTemplates(projectTexts))
  run.findings.push(...semanticAsFindings(semantic, run.findings, texts))
  run.scanner({ id: 'semantic-analyzer', state: 'ran', detail: `${semantic.length} candidate(s), ${semantic.filter((item) => item.flow).length} with a traced flow` })

  // شجرة Tree-sitter: رسم الاستدعاءات بين الدوال والملفات، والكاشفات البنيوية.
  const models = await buildModels(options.files, texts)
  const reach = analyzeReach(models, semantic, texts)
  const arch = archFindings(detectArchitecture(models, texts, options.files.map((file) => file.path)))
  run.findings.push(...arch)
  const reachable = [...reach.values()].filter((item) => item.origin === 'request').length
  run.scanner({ id: 'call-graph', state: models.length ? 'ran' : 'skipped', detail: `${models.length} file(s) parsed, ${reachable} sink(s) reachable from request input` })
  run.scanner({ id: 'architecture', state: models.length ? 'ran' : 'skipped', detail: `${arch.length} structural finding(s)` })

  const votes = await adversarialVotes(run, options, semantic, reach)
  const execution = await proofTests(run, options, models, semantic, reach, votes)
  const verified = verifyFindings({ findings: run.findings, semantic, texts, modelVotes: votes, reach, execution })
  run.findings.length = 0
  run.findings.push(...verified.kept)
  return verified
}

async function adversarialVotes(
  run: ScanRun,
  options: { provider: LlmProvider | null; model?: string; texts: Map<string, string> },
  semantic: SemanticFinding[],
  reach: ReturnType<typeof analyzeReach>
): Promise<ModelVote[]> {
  if (!options.provider || run.stopped()) return []
  const draft = verifyFindings({ findings: run.findings, semantic, texts: options.texts, reach })
  const candidates = draft.kept
    .filter((item) => item.verification?.verdict === 'needs_validation' && item.file && item.line && FLOW.has(item.verification.cls) && item.verification.gates.corroboration.status === 'fail')
    .map((item) => ({ file: item.file!, line: item.line!, cls: item.verification!.cls }))
  if (candidates.length === 0) return []
  const verifier = await runModelVerifier({ provider: options.provider, model: options.model || options.provider.defaultModel, guard: run.guard, candidates, texts: options.texts, max: 10, signal: run.abortSignal })
  run.addUsage(verifier)
  run.scanner({ id: 'model-verifier', state: 'ran', detail: `${verifier.votes.length} vote(s), ${verifier.dropped} dropped for unverifiable quotes` })
  return verifier.votes
}

async function proofTests(
  run: ScanRun,
  options: { root: string; texts: Map<string, string>; poc: boolean },
  models: Awaited<ReturnType<typeof buildModels>>,
  semantic: SemanticFinding[],
  reach: ReturnType<typeof analyzeReach>,
  votes: ModelVote[]
): Promise<Map<string, ExecutionEvidence>> {
  if (!options.poc || run.stopped()) return new Map()
  const draft = verifyFindings({ findings: run.findings, semantic, texts: options.texts, modelVotes: votes, reach })
  const cases = pocCases(draft.kept, models, options.texts)
  const proof = await runPoc(options.root, cases, Math.max(run.limits.commandTimeoutMs, 120_000))
  run.scanner({ id: 'poc-sandbox', state: proof.evidence.size ? 'ran' : 'skipped', detail: proof.note })
  return proof.evidence
}
