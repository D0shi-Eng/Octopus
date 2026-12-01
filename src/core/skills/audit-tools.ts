/** يغلف مدققي Cloudflare كما هما. لا يعيد كتابة قواعد المخطط. */

import { createRequire } from 'node:module'
import path from 'node:path'
import type { SkillPack } from './load'
import { readBoundedUtf8, SafeFileError, writeBoundedUtf8 } from './safe-file'

const require = createRequire(import.meta.url)

export interface ValidatorModule {
  validateDocument: (value: unknown, schema?: unknown) => string[]
  canonicalCoverageId?: (refs: Record<string, string>) => string
}

export function loadValidators(pack: SkillPack): { findings: ValidatorModule; ledger: ValidatorModule; schema: unknown } {
  const findings = require(path.join(pack.dir, 'validate-findings.cjs')) as ValidatorModule
  const ledger = require(path.join(pack.dir, 'validate-coverage-ledger.cjs')) as ValidatorModule
  const schema = require(path.join(pack.dir, 'report-schema.json')) as unknown
  return { findings, ledger, schema }
}

/** يقرأ JSON داخل جذر المشروع. الغياب ملف مفقود. الرابط أو الحجم الزائد يُرفض. */
export async function readJson(root: string, file: string): Promise<unknown | null> {
  try {
    return JSON.parse(readBoundedUtf8(root, file)) as unknown
  } catch (error) {
    if (isMissing(error)) return null
    if (error instanceof SafeFileError) throw error
    return null
  }
}

export async function writeJson(root: string, file: string, value: unknown): Promise<void> {
  writeBoundedUtf8(root, file, `${JSON.stringify(value, null, 2)}\n`)
}

function isMissing(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && 'code' in error && (error as { code?: string }).code === 'ENOENT')
}

/** مجلد سجلات التدقيق داخل مجلد حالة المشروع (لا داخل المستودع). */
export const AUDIT_DIR = 'security-audit'
