/** أوامر المشروع المسموحة فقط. على ويندوز نحلّ *.cmd بلا shell: true. */

import { knownToolDirs } from './tool-dirs'
import { constants } from 'node:fs'
import { accessSync } from 'node:fs'
import path from 'node:path'
import { sanitizedEnv } from '../cli/exec'
import { findInPath } from '../cli/locate'
import { spawnCaptured } from './spawn-file'

const ALLOWED = new Set(['npm', 'pnpm', 'yarn', 'node', 'python', 'python3', 'pytest', 'go', 'cargo', 'git', 'semgrep', 'clamscan', 'gitleaks', 'osv-scanner', 'codeql'])
const UNSAFE = /[\0\r\n&|<>^%"!]/

export interface CommandResult {
  command: string
  args: string[]
  exitCode: number | null
  timedOut: boolean
  output: string
  /** في وضع التقرير: الناتج تجاوز السقف فلم يُحفظ كاملاً. */
  truncated?: boolean
}

export function resolveAllowedCommand(command: string, pathEnv = process.env.PATH ?? '', platform: NodeJS.Platform = process.platform): string | null {
  if (!ALLOWED.has(command)) return null
  return findInPath({
    names: [command],
    pathEnv,
    extraDirs: knownToolDirs(platform),
    platform,
    exists: (full) => {
      try {
        accessSync(full, constants.F_OK)
        return true
      } catch {
        return false
      }
    }
  })
}

export async function runAllowed(command: string, args: string[], cwd: string, timeoutMs: number, report?: { bytes: number }): Promise<CommandResult> {
  if (!ALLOWED.has(command)) {
    return { command, args, exitCode: null, timedOut: false, output: 'الأمر خارج القائمة المسموحة' }
  }
  if (args.some((arg) => UNSAFE.test(arg))) {
    return { command, args, exitCode: null, timedOut: false, output: 'وسيط غير مقبول' }
  }
  const resolved = resolveAllowedCommand(command)
  if (!resolved) {
    return { command, args, exitCode: null, timedOut: false, output: 'الأمر غير موجود في PATH' }
  }
  const result = await spawnCaptured(resolved, args, { cwd: path.resolve(cwd), timeoutMs, env: sanitizedEnv(), reportBytes: report?.bytes })
  // وضع التقرير: ناتج الأداة القياسي كاملاً بلا خلطه بالأخطاء ولا قصّه من أوله.
  if (report) return { command, args, exitCode: result.exitCode, timedOut: result.timedOut, output: result.stdout, truncated: result.stdoutTruncated === true }
  return {
    command,
    args,
    exitCode: result.exitCode,
    timedOut: result.timedOut,
    output: `${result.stdout}${result.stderr}`.slice(-8_000)
  }
}

/** ملف معروف بالاسم والمجلد فقط. لا يقبل مساراً من المستخدم. */
export async function runKnownBinary(file: string, args: string[], cwd: string, timeoutMs: number): Promise<CommandResult> {
  const base = path.basename(file).toLowerCase()
  const folder = path.dirname(file).toLowerCase()
  const allowed = base === 'mpcmdrun.exe' && folder.includes(`${path.sep}windows defender`)
  if (!allowed || args.some((arg) => UNSAFE.test(arg))) {
    return { command: base, args, exitCode: null, timedOut: false, output: 'الأمر خارج القائمة المسموحة' }
  }
  const result = await spawnCaptured(file, args, { cwd: path.resolve(cwd), timeoutMs, env: sanitizedEnv() })
  return {
    command: base,
    args,
    exitCode: result.exitCode,
    timedOut: result.timedOut,
    output: `${result.stdout}${result.stderr}`.slice(-8_000)
  }
}
