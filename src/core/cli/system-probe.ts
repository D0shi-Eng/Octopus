/** ربط الكشف بالنظام: which أو where.exe، ثم مسارات التثبيت المعروفة. */

import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { spawnCaptured } from '../tools/spawn-file'
import { resolveAllowedCommand } from '../tools/command'
import { detectClis } from './detect'
import { runSpec } from './exec'
import { officialInstallDirs, readNpmGlobalBin } from './install-dirs'
import { findInPath, parseLocatorOutput } from './locate'
import type { CliReport } from './types'

function runLocator(command: string): Promise<string[]> {
  const cmd = process.platform === 'win32' ? 'where.exe' : 'which'
  return new Promise((resolve) => {
    execFile(cmd, [command], { timeout: 4_000, windowsHide: true, shell: false }, (error, stdout) => {
      if (error && !stdout) resolve([])
      else resolve(parseLocatorOutput(stdout))
    })
  })
}

export async function detectInstalledClis(): Promise<CliReport[]> {
  const extra = officialInstallDirs(process.env, process.platform)
  const npmBin = await readNpmGlobalBin({
    platform: process.platform,
    resolveNpm: () => resolveAllowedCommand('npm'),
    run: async (file, args) => {
      const result = await spawnCaptured(file, args, { timeoutMs: 8_000 })
      return { exitCode: result.exitCode, stdout: result.stdout }
    }
  })
  if (npmBin) extra.push(npmBin)
  return detectClis({
    async locate(binaries) {
      for (const name of binaries) {
        const fromLocator = await runLocator(name)
        const hit = fromLocator.find((item) => existsSync(item) && runnableOnPlatform(item))
        if (hit) return hit
      }
      return findInPath({
        names: binaries,
        pathEnv: process.env.PATH ?? '',
        extraDirs: extra,
        platform: process.platform,
        exists: existsSync
      })
    },
    run(bin, args, timeoutMs) {
      return runSpec(bin, args, timeoutMs)
    },
    configured: (id) => hasSavedAuthType(id)
  })
}

/** يكفي وجود security.auth.selectedType (أو selectedType القديم) في إعدادات جيميناي؛ لا تُقرأ ملفات الرموز. */
export async function hasSavedAuthType(id: string, home = homedir()): Promise<boolean> {
  if (id !== 'gemini') return false
  try {
    const raw = JSON.parse(await readFile(path.join(home, '.gemini', 'settings.json'), 'utf8')) as Record<string, unknown>
    const auth = (raw.security as { auth?: { selectedType?: unknown } } | undefined)?.auth
    const type = auth?.selectedType ?? raw.selectedType
    return typeof type === 'string' && type.length > 0
  } catch {
    return false
  }
}

/** على ويندوز يعيد where.exe أيضاً سكربت sh بلا امتداد بجانب ‎.cmd؛ لا يمكن تشغيله فيُتجاهل. */
export function runnableOnPlatform(file: string, platform: NodeJS.Platform = process.platform): boolean {
  if (platform !== 'win32') return true
  return /\.(exe|cmd|bat|com)$/i.test(file)
}
