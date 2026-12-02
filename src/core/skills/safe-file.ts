/**
 * قراءة وكتابة ملف عادي بحد حجم، بلا تتبع الرابط الأخير أو مجلد وسيط.
 * مدققات Cloudflare تبقى كما هي: على ويندوز O_NOFOLLOW يساوي صفراً فترفض واجهتها كل ملف.
 * هذا المسار للمنتج فقط، ويفشل مغلقاً بدل ReadFile العادي.
 */

import { spawnSync } from 'node:child_process'
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readSync, writeSync } from 'node:fs'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { TextDecoder } from 'node:util'

export const AUDIT_INPUT_MAX_BYTES = 5 * 1024 * 1024

export class SafeFileError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SafeFileError'
  }
}

export function vendorNoFollowAvailable(): boolean {
  const noFollow = constants.O_NOFOLLOW
  const nonBlock = constants.O_NONBLOCK
  return Number.isInteger(noFollow) && noFollow !== 0 && Number.isInteger(nonBlock) && nonBlock !== 0
}

export function readBoundedUtf8(root: string, file: string, maxBytes = AUDIT_INPUT_MAX_BYTES): string {
  const bytes = readBoundedBytes(root, file, maxBytes)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new SafeFileError('input is not valid UTF-8')
  }
}

export function writeBoundedUtf8(root: string, file: string, text: string, maxBytes = AUDIT_INPUT_MAX_BYTES): void {
  const bytes = Buffer.from(text, 'utf8')
  if (bytes.length > maxBytes) throw new SafeFileError(`input exceeds ${maxBytes} byte limit`)
  if (process.platform === 'win32') {
    runWindows(root, file, 'write', maxBytes, bytes)
    const back = runWindows(root, file, 'read', maxBytes)
    if (!back.equals(bytes)) throw new SafeFileError('input could not be opened or read safely')
    return
  }
  if (!vendorNoFollowAvailable()) throw new SafeFileError('OS no-follow and nonblocking input protection is unavailable')
  const parts = partsInside(root, file)
  let dirFd = openDirectory(root)
  try {
    for (let index = 0; index < parts.length - 1; index++) {
      dirFd = ensureDirectory(dirFd, parts[index])
    }
    const fileFd = openRelative(dirFd, parts[parts.length - 1], constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW)
    try {
      const stat = fstatSync(fileFd)
      if (!stat.isFile()) throw new SafeFileError('input must be a regular file')
      let offset = 0
      while (offset < bytes.length) offset += writeSync(fileFd, bytes, offset, bytes.length - offset)
    } finally {
      closeSync(fileFd)
    }
  } finally {
    closeQuiet(dirFd)
  }
}

function readBoundedBytes(root: string, file: string, maxBytes: number): Buffer {
  if (process.platform === 'win32') return runWindows(root, file, 'read', maxBytes)
  if (!vendorNoFollowAvailable()) throw new SafeFileError('OS no-follow and nonblocking input protection is unavailable')
  const parts = partsInside(root, file)
  let dirFd = openDirectory(root)
  try {
    for (let index = 0; index < parts.length - 1; index++) {
      const next = openRelative(dirFd, parts[index], constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW)
      closeQuiet(dirFd)
      dirFd = next
    }
    const fileFd = openRelative(dirFd, parts[parts.length - 1], constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try {
      const stat = fstatSync(fileFd)
      if (!stat.isFile()) throw new SafeFileError('input must be a regular file')
      if (stat.size > maxBytes) throw new SafeFileError(`input exceeds ${maxBytes} byte limit`)
      return readFd(fileFd, maxBytes)
    } finally {
      closeQuiet(fileFd)
    }
  } finally {
    closeQuiet(dirFd)
  }
}

function openDirectory(root: string): number {
  try {
    return openSync(root, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW)
  } catch (error) {
    throw mapOpen(error)
  }
}

function openRelative(dirFd: number, name: string, flags: number): number {
  const relative = path.join('/proc/self/fd', String(dirFd), name)
  try {
    return openSync(relative, flags, 0o644)
  } catch (error) {
    try {
      if (lstatSync(relative).isSymbolicLink()) throw new SafeFileError('input must not be a symlink')
    } catch (inner) {
      if (inner instanceof SafeFileError) throw inner
    }
    throw mapOpen(error)
  }
}

function ensureDirectory(dirFd: number, name: string): number {
  const relative = path.join('/proc/self/fd', String(dirFd), name)
  try {
    mkdirSync(relative)
  } catch (error) {
    if (!isCode(error, 'EEXIST')) throw mapOpen(error)
  }
  const next = openRelative(dirFd, name, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW)
  closeQuiet(dirFd)
  return next
}

function readFd(fd: number, maxBytes: number): Buffer {
  const chunks: Buffer[] = []
  const buffer = Buffer.allocUnsafe(64 * 1024)
  let total = 0
  while (true) {
    let count = 0
    try {
      count = readSync(fd, buffer, 0, buffer.length, null)
    } catch (error) {
      if (isCode(error, 'EAGAIN')) throw new SafeFileError('input must be a regular file')
      throw error
    }
    if (count === 0) break
    total += count
    if (total > maxBytes) throw new SafeFileError(`input exceeds ${maxBytes} byte limit`)
    chunks.push(Buffer.from(buffer.subarray(0, count)))
  }
  return Buffer.concat(chunks, total)
}

function partsInside(root: string, file: string): string[] {
  const relative = path.relative(root, file)
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) throw new SafeFileError('path escapes root')
  const parts = relative.split(/[\\/]/).filter(Boolean)
  if (parts.length === 0 || parts.some((part) => part === '.' || part === '..')) throw new SafeFileError('path escapes root')
  return parts
}

function mapOpen(error: unknown): Error {
  if (isCode(error, 'ELOOP') || isCode(error, 'EMLINK')) return new SafeFileError('input must not be a symlink')
  if (isCode(error, 'EISDIR') || isCode(error, 'ENOTDIR')) return new SafeFileError('input must be a regular file')
  return error instanceof Error ? error : new SafeFileError('input could not be opened or read safely')
}

function isCode(error: unknown, code: string): boolean {
  return Boolean(error && typeof error === 'object' && 'code' in error && (error as { code: string }).code === code)
}

function closeQuiet(fd: number): void {
  try {
    closeSync(fd)
  } catch {
    /* أُغلق من قبل */
  }
}

function runWindows(root: string, file: string, mode: 'read' | 'write', maxBytes: number, stdin?: Buffer): Buffer {
  const parts = partsInside(root, file)
  const script = windowsScript()
  const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const result = spawnSync(powershell, [
    '-NoProfile',
    '-NonInteractive',
    '-ExecutionPolicy',
    'Bypass',
    '-File',
    script,
    '-Root',
    root,
    '-PartsB64',
    Buffer.from(JSON.stringify(parts), 'utf8').toString('base64'),
    '-MaxBytes',
    String(maxBytes),
    '-Mode',
    mode
  ], {
    input: stdin,
    timeout: 15_000,
    windowsHide: true,
    shell: false,
    maxBuffer: maxBytes + 64_000
  })
  if (result.error) throw new SafeFileError(result.error.message)
  const stderr = result.stderr.toString('utf8').trim()
  if (result.status !== 0) {
    if (stderr.startsWith('MISSING')) {
      const missing = new Error('missing') as NodeJS.ErrnoException
      missing.code = 'ENOENT'
      throw missing
    }
    if (stderr.startsWith('SYMLINK')) throw new SafeFileError('input must not be a symlink')
    if (stderr.startsWith('TOOBIG')) throw new SafeFileError(`input exceeds ${maxBytes} byte limit`)
    if (stderr.startsWith('NOTFILE')) throw new SafeFileError('input must be a regular file')
    if (stderr.startsWith('NOTWRITTEN')) throw new SafeFileError('input could not be opened or read safely')
    if (stderr.startsWith('ESCAPE')) throw new SafeFileError('path escapes root')
    throw new SafeFileError(stderr || 'input could not be opened or read safely')
  }
  const stdout = result.stdout
  if (stdout.length > maxBytes) throw new SafeFileError(`input exceeds ${maxBytes} byte limit`)
  return stdout
}

/**
 * مسار السكربت المساعد من موارد التطبيق أو من شجرة الكود نفسها، لا من مجلد العمل أبداً:
 * مجلد العمل قد يكون مستودعاً غير موثوق، وتشغيل سكربت منه تنفيذ لكود المستودع على المضيف.
 */
export function windowsScriptCandidates(moduleDir: string, resources: string | undefined): string[] {
  const out: string[] = []
  if (resources) out.push(path.join(resources, 'win-safe-file.ps1'))
  // التطوير والاختبار: src/core/skills أو out/main ← جذر الكود/scripts.
  for (const up of ['../../..', '../..']) out.push(path.resolve(moduleDir, up, 'scripts', 'win-safe-file.ps1'))
  return out
}

function windowsScript(): string {
  const resources = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath
  const moduleDir = path.dirname(fileURLToPath(import.meta.url))
  const found = windowsScriptCandidates(moduleDir, resources).find((candidate) => existsSync(candidate))
  if (!found) throw new SafeFileError('win-safe-file.ps1 missing')
  return found
}
