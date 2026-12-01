/** خزنة المفاتيح. لا يُكتب سر بلا تشفير النظام، والنص القديم يُعاد تشفيره عند توفر السلسلة. */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { app, safeStorage } from 'electron'

type SecretMap = Record<string, string>

function file(): string {
  return path.join(app.getPath('userData'), 'secrets.json')
}

function read(): SecretMap {
  try {
    return JSON.parse(readFileSync(file(), 'utf8')) as SecretMap
  } catch {
    return {}
  }
}

function write(data: SecretMap): void {
  mkdirSync(path.dirname(file()), { recursive: true })
  writeFileSync(file(), JSON.stringify(data), { mode: 0o600 })
}

export function keychainAvailable(): boolean {
  return safeStorage.isEncryptionAvailable()
}

export function setSecret(id: string, value: string): void {
  const all = read()
  if (!value.trim()) {
    delete all[id]
    write(all)
    return
  }
  if (!keychainAvailable()) throw new Error('سلسلة المفاتيح غير متاحة، ولم يُحفظ المفتاح')
  all[id] = `enc:${safeStorage.encryptString(value.trim()).toString('base64')}`
  write(all)
}

export function getSecret(id: string): string {
  const all = read()
  const raw = all[id]
  if (!raw) return ''
  const split = raw.indexOf(':')
  if (split < 0) return ''
  const kind = raw.slice(0, split)
  const data = raw.slice(split + 1)
  if (kind === 'enc' && keychainAvailable()) return safeStorage.decryptString(Buffer.from(data, 'base64'))
  if (kind !== 'plain' || !keychainAvailable()) return ''
  const value = Buffer.from(data, 'base64').toString('utf8')
  all[id] = `enc:${safeStorage.encryptString(value).toString('base64')}`
  write(all)
  return value
}

export function secretStatus(): Record<string, { present: boolean; plain: boolean }> {
  const out: Record<string, { present: boolean; plain: boolean }> = {}
  for (const [id, raw] of Object.entries(read())) out[id] = { present: true, plain: raw.startsWith('plain:') }
  return out
}
