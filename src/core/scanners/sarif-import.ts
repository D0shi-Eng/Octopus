/**
 * استيراد SARIF 2.1.0 عام (CodeQL أو أي أداة متوافقة) إلى نتائج أخطبوط.
 * المعرّف sarif-<قاعدة الأداة> يبقى كما أعلنته الأداة؛ التصنيف إلى فئة ثغرة يتم في verify/classify.
 */

import path from 'node:path'
import type { Finding } from '../domain/finding'
import { withLocale } from '../domain/present'
import { shortHash } from '../util/hash'

interface SarifLocation { physicalLocation?: { artifactLocation?: { uri?: string }; region?: { startLine?: number } } }
interface SarifResult { ruleId?: string; level?: string; message?: { text?: string }; locations?: SarifLocation[] }
interface SarifRun { tool?: { driver?: { name?: string } }; results?: SarifResult[] }

const MAX_RESULTS = 200

/** يعيد null إن لم يكن النص SARIF صالحاً. لا يقبل مسارات خارج جذر المشروع. */
export function findingsFromSarif(text: string, root: string, locale: 'ar' | 'en'): Finding[] | null {
  let runs: SarifRun[]
  try {
    const json = JSON.parse(text) as { runs?: SarifRun[] }
    if (!Array.isArray(json.runs)) return null
    runs = json.runs
  } catch {
    return null
  }
  const out: Finding[] = []
  for (const run of runs) {
    const tool = (run.tool?.driver?.name ?? 'sarif').slice(0, 40)
    for (const result of run.results ?? []) {
      if (out.length >= MAX_RESULTS) return out
      const location = result.locations?.[0]?.physicalLocation
      const file = projectRelative(root, location?.artifactLocation?.uri ?? '')
      if (!file) continue
      const rule = (result.ruleId ?? 'unknown').replace(/[^\w./-]/g, '').slice(0, 80)
      const line = location?.region?.startLine
      const fingerprint = shortHash(`sarif:${tool}:${file}:${line ?? 0}:${rule}`)
      const message = (result.message?.text ?? '').slice(0, 400)
      out.push({
        id: `sf_${fingerprint.slice(0, 10)}`,
        agentId: 'sarif',
        ruleId: `sarif-${rule}`,
        severity: result.level === 'error' ? 'high' : result.level === 'warning' ? 'medium' : 'low',
        ...withLocale(locale, {
          titleAr: `${tool}: ${rule}`,
          titleEn: `${tool}: ${rule}`,
          explanationAr: message || 'نتيجة مستوردة من SARIF. لم يُشغَّل استغلال.',
          explanationEn: message || 'Imported from SARIF. No exploit was run.',
          suggestionAr: 'راجع السطر ومسار البيانات الذي وصفته الأداة.',
          suggestionEn: 'Review the line and the data path the tool described.'
        }),
        file,
        line,
        confidence: 'medium',
        fingerprint
      })
    }
  }
  return out
}

/** يحوّل URI إلى مسار نسبي داخل المشروع، أو null إن خرج عنه. */
function projectRelative(root: string, uri: string): string | null {
  if (!uri) return null
  let raw = uri
  if (raw.startsWith('file://')) {
    try {
      raw = decodeURIComponent(new URL(raw).pathname).replace(/^\/([A-Za-z]:)/, '$1')
    } catch {
      return null
    }
  }
  const absolute = path.resolve(root, raw)
  const relative = path.relative(path.resolve(root), absolute)
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return null
  return relative.split(path.sep).join('/')
}
