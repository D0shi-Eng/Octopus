/** فحوصات على شكل المشروع لا على سطر واحد. */

import { readFile } from 'node:fs/promises'
import type { FileEntry, StackProfile } from '../domain/events'
import type { Finding, FindingCopy } from '../domain/finding'
import { withLocale } from '../domain/present'
import { isEnvPath } from '../tools/sensitive'
import { shortHash } from '../util/hash'
import { resolveInside } from '../util/path'

export async function findingsFromProjectRules(
  agentId: string,
  rules: string[],
  root: string,
  files: FileEntry[],
  stack: StackProfile,
  locale: 'ar' | 'en' = 'ar'
): Promise<Finding[]> {
  const out: Finding[] = []
  for (const rule of rules) {
    const found = await runRule(agentId, rule, root, files, stack, locale)
    if (found) out.push(found)
  }
  return out
}

async function runRule(
  agentId: string,
  rule: string,
  root: string,
  files: FileEntry[],
  stack: StackProfile,
  locale: 'ar' | 'en'
): Promise<Finding | null> {
  if (rule === 'tracked-env') {
    const env = files.find((file) => isEnvPath(file.path))
    if (!env) return null
    return make(agentId, rule, 'high', locale, {
      titleAr: 'ملف بيئة داخل المشروع',
      titleEn: 'Environment file inside the project',
      explanationAr: `الملف ${env.path} فُحص محلياً ولم يُرسل إلى نموذج.`,
      explanationEn: `${env.path} was scanned locally and was not sent to a model.`,
      suggestionAr: 'أبقِه خارج المستودع وأضف اسمه إلى .gitignore.',
      suggestionEn: 'Keep it out of the repository and add its name to .gitignore.'
    }, env.path)
  }
  if (rule === 'no-tests') {
    const hasTests = files.some((file) => /(\.|\/)(test|spec)\.|__tests__\/|\/tests?\//.test(file.path))
    if (hasTests || files.length < 2) return null
    return make(agentId, rule, 'medium', locale, {
      titleAr: 'لا تظهر اختبارات',
      titleEn: 'No tests are visible',
      explanationAr: 'لم يُعثر على ملفات اختبار بالأسماء الشائعة.',
      explanationEn: 'No commonly named test files were found.',
      suggestionAr: 'أضف اختبارات للمسارات التي تمس مالاً أو صلاحيات.',
      suggestionEn: 'Add tests for paths that touch money or permissions.'
    })
  }
  if (rule === 'wildcard-deps') {
    const pkg = files.find((file) => file.path === 'package.json')
    if (!pkg) return null
    try {
      const pkgAbs = resolveInside(root, pkg.path)
      if (!pkgAbs) return null
      const json = JSON.parse(await readFile(pkgAbs, 'utf8')) as { dependencies?: Record<string, string> }
      const wild = Object.entries(json.dependencies ?? {}).filter(([, version]) => version === '*' || version === 'latest')
      if (wild.length === 0) return null
      const names = wild.map(([name]) => name).join(', ')
      return make(agentId, rule, 'medium', locale, {
        titleAr: 'تبعية بلا إصدار مثبّت',
        titleEn: 'Dependency without a pinned version',
        explanationAr: `${names} تستخدم * أو latest.`,
        explanationEn: `${names} ${wild.length === 1 ? 'uses' : 'use'} * or latest.`,
        suggestionAr: 'ثبّت إصداراً صريحاً وأضف ملف قفل.',
        suggestionEn: 'Pin an explicit version and add a lockfile.'
      }, 'package.json')
    } catch {
      return null
    }
  }
  if (rule === 'docker-latest') {
    const docker = files.find((file) => (file.path.split('/').pop() ?? '').startsWith('Dockerfile'))
    if (!docker) return null
    const dockerAbs = resolveInside(root, docker.path)
    const text = dockerAbs ? await readFile(dockerAbs, 'utf8').catch(() => '') : ''
    const latest = /:latest\b/.test(text)
    const rootUser = /\bUSER\s+root\b/.test(text)
    if (!latest && !rootUser) return null
    const arBits = [latest ? 'الوسم latest' : '', rootUser ? 'التشغيل كجذر' : ''].filter(Boolean).join(' و')
    const enBits = [latest ? 'the latest tag' : '', rootUser ? 'running as root' : ''].filter(Boolean).join(' and ')
    return make(agentId, rule, 'medium', locale, {
      titleAr: 'صورة حاوية غير مثبّتة',
      titleEn: 'Unpinned container image',
      explanationAr: `في ${docker.path}: ${arBits}.`,
      explanationEn: `In ${docker.path}: ${enBits}.`,
      suggestionAr: 'ثبّت وسماً محدداً وشغّل العملية بمستخدم غير جذري.',
      suggestionEn: 'Pin a specific tag and run the process as a non-root user.'
    }, docker.path)
  }
  if (rule === 'typescript-without-config' && stack.languages.includes('typescript')) {
    if (files.some((file) => file.path.endsWith('tsconfig.json'))) return null
    return make(agentId, rule, 'low', locale, {
      titleAr: 'تايب سكربت بلا tsconfig',
      titleEn: 'TypeScript without tsconfig',
      explanationAr: 'توجد ملفات تايب سكربت بلا إعداد للمترجم.',
      explanationEn: 'TypeScript files exist without a compiler config.',
      suggestionAr: 'أضف tsconfig حتى يمكن فحص الأنواع.',
      suggestionEn: 'Add a tsconfig so types can be checked.'
    })
  }
  return null
}

function make(
  agentId: string,
  rule: string,
  severity: Finding['severity'],
  locale: 'ar' | 'en',
  copy: FindingCopy,
  file?: string
): Finding {
  const fingerprint = shortHash(`${rule}:${file ?? 'project'}`)
  return {
    id: `p_${fingerprint.slice(0, 10)}`,
    agentId,
    ruleId: rule,
    severity,
    ...withLocale(locale, copy),
    file,
    confidence: 'medium',
    fingerprint
  }
}
