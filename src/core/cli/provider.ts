/** مزوّد يمرّر النص إلى الأداة الرسمية. الرمز يبقى داخل تلك الأداة. */

import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { estimateTokensFromText } from '../providers/cost'
import type { CompletionRequest, LlmProvider, StreamPart } from '../providers/types'
import { invocationAllowed, runSpec } from './exec'
import { deliverCliPrompt, usableCliModel, type CliSpec } from './specs'

export function createCliProvider(spec: CliSpec, bin: string, model: string, options?: { timeoutMs?: number }): LlmProvider {
  if (!invocationAllowed(bin, spec)) throw new Error('الأمر لا يطابق الأداة المعرّفة')
  const chosen = usableCliModel(spec, model)
  return {
    id: spec.providerId,
    labelAr: spec.labelAr,
    labelEn: spec.labelEn,
    kind: 'cli',
    defaultModel: chosen || spec.defaultModel,
    models: spec.models.length ? spec.models : [chosen || spec.id],
    complete(request) {
      return completeCli(spec, bin, request, options?.timeoutMs ?? 120_000)
    }
  }
}

async function* completeCli(spec: CliSpec, bin: string, request: CompletionRequest, timeoutMs: number): AsyncIterable<StreamPart> {
  const model = spec.passesModel ? usableCliModel(spec, request.model) : spec.defaultModel
  const prompt = request.messages.map((message) => `${message.role}: ${message.content}`).join('\n\n')
  const plan = deliverCliPrompt(spec, model || spec.defaultModel, prompt)
  // كل أداة مزوّد تعمل في مجلد مؤقت فارغ، لا في مجلد المشروع: الشيفرة تصلها داخل الموجّه فقط،
  // فأي أداة قراءة أو كتابة لدى المزوّد لا تصل إلى ملفات المستخدم مهما كانت صلاحياتها.
  const isolated = await mkdtemp(path.join(tmpdir(), 'octopus-cli-'))
  const result = await runSpec(bin, plan.args, timeoutMs, isolated, plan.stdin, request.signal).finally(() => rm(isolated, { recursive: true, force: true }))
  const stdout = (result.stdout ?? '').trim()
  const stderr = (result.stderr ?? '').trim()
  const answer = stdout || (result.exitCode === 0 ? stderr : '')
  let finish = 'stop'
  if (result.timedOut) {
    finish = 'timeout'
    yield { type: 'text', text: 'انتهت مهلة الأداة. إن طُلب تسجيل الدخول فشغّل أمر الدخول في الطرفية.\nThe CLI timed out. If it asked you to log in, run the vendor login command in a terminal.' }
  } else if (result.exitCode !== 0 || !answer) {
    finish = 'error'
    const detail = (stderr || stdout || result.output).slice(0, 500)
    yield {
      type: 'text',
      text: `الأداة خرجت دون إجابة صالحة. إن لم تكن الجلسة فعّالة فشغّل أمر الدخول في الطرفية.\nThe CLI exited without a usable answer. If the session is inactive, run the vendor login command in a terminal.\n${detail}`
    }
  } else {
    yield { type: 'text', text: answer }
  }
  yield {
    type: 'usage',
    usage: {
      inputTokens: estimateTokensFromText(prompt),
      outputTokens: estimateTokensFromText(answer),
      estimated: true
    }
  }
  yield { type: 'done', finishReason: finish, promptSourceChars: plan.sourceChars, promptSentChars: plan.sentChars }
}
