/** مسارات العرض وحجب الأسرار قبل الحفظ أو التصدير. */

import path from 'node:path'

export function toPosix(filePath: string): string {
  return filePath.split(path.sep).join('/')
}

export function redactQuoted(line: string): string {
  return line.replace(/(['"`])[^'"`\n]{6,}\1/g, '$1•••$1')
}

export function redactSecrets(text: string): string {
  return text
    .replace(/(['"`])(?:sk-|ghp_|xox[baprs]-|AKIA)[^'"`\n]{4,}\1/gi, '$1•••$1')
    .replace(/\bsk-(?:live|test)-[A-Za-z0-9_-]{6,}\b/g, 'sk-•••')
}

export function envNameFromIdentifier(name: string): string {
  const split = name.replace(/([a-z0-9])([A-Z])/g, '$1_$2')
  const cleaned = split.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').toUpperCase()
  return cleaned || 'SECRET'
}
