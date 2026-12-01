/** قراءة وكتابة وتدقيق سجلات security-audit بأسماء معروفة فقط. */

import path from 'node:path'
import { AUDIT_DIR, loadValidators, readJson, writeJson } from '../skills/audit-tools'
import { loadSkillPack } from '../skills/load'
import { SafeFileError } from '../skills/safe-file'

const AUDIT_FILES = new Set(['findings.json', 'coverage-ledger.json', 'run-metadata.json', 'architecture.json'])

/**
 * مخزن سجلات التدقيق. stateDir مجلد حالة المشروع خارج المستودع، لا جذر المشروع.
 * لم يعد أداة للنموذج: الأدوار الوهمية التي كانت تعلنها لم تُشغَّل قط.
 */
export async function dispatchAuditTool(
  name: string,
  args: Record<string, unknown>,
  stateDir: string,
  skillDir: string
): Promise<unknown> {
  if (name === 'read_audit') {
    const file = auditFile(args.file)
    if (!file) return { error: 'ملف تدقيق غير مسموح' }
    return { file, value: await readJson(stateDir, path.join(stateDir, AUDIT_DIR, file)) }
  }
  if (name === 'write_audit') {
    const file = auditFile(args.file)
    if (!file) return { error: 'ملف تدقيق غير مسموح' }
    if (!('value' in args)) return { error: 'قيمة الكتابة ناقصة' }
    await writeJson(stateDir, path.join(stateDir, AUDIT_DIR, file), args.value)
    return { ok: true, file }
  }
  if (name === 'validate_findings' || name === 'validate_coverage') {
    const pack = await loadSkillPack(skillDir)
    if (!pack) return { ok: false, errors: ['حزمة security-audit غير موجودة'] }
    const validators = loadValidators(pack)
    const errors = name === 'validate_findings'
      ? validators.findings.validateDocument(args.records, validators.schema)
      : validators.ledger.validateDocument(args.units)
    return { ok: errors.length === 0, errors: errors.slice(0, 8) }
  }
  return { error: 'أداة تدقيق غير معروفة' }
}

export function auditFailure(error: unknown): string {
  if (error instanceof SafeFileError) return error.message
  return error instanceof Error ? error.message : 'audit tool failed'
}

function auditFile(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const normalized = value.replace(/\\/g, '/')
  if (normalized.includes('/') || normalized.includes('..')) return null
  return AUDIT_FILES.has(normalized) ? normalized : null
}
