/**
 * تشغيل أوامر المشروع غير الموثوق داخل حاوية معزولة: بلا شبكة، بلا صلاحيات، بحدود موارد،
 * وعلى نسخة مؤقتة من المشروع لا على الأصل. البديل الوحيد تشغيل على الجهاز بموافقة صريحة في الإعدادات.
 */

import { cp, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { findInPath } from '../cli/locate'
import { sanitizedEnv } from '../cli/exec'
import { spawnCaptured } from '../tools/spawn-file'
import { accessSync, constants } from 'node:fs'

export type ChecksPolicy = 'sandbox' | 'host' | 'off'

export interface SandboxResult {
  exitCode: number | null
  timedOut: boolean
  output: string
}

/** صورة رسمية لكل أداة. لا تثبيت حزم داخل الحاوية لأن الشبكة مقطوعة. */
export const IMAGES: Record<string, string> = {
  npm: 'node:22-bookworm-slim',
  node: 'node:22-bookworm-slim',
  go: 'golang:1.23-bookworm',
  cargo: 'rust:1-slim-bookworm',
  python3: 'python:3.12-slim-bookworm',
  python: 'python:3.12-slim-bookworm',
  pytest: 'python:3.12-slim-bookworm'
}

const SKIP = new Set(['.git', '.octopus'])

export function dockerBinary(): string | null {
  return findInPath({
    names: ['docker'],
    pathEnv: process.env.PATH ?? '',
    extraDirs: process.platform === 'win32' ? ['C:\\Program Files\\Docker\\Docker\\resources\\bin'] : [],
    platform: process.platform,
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

/** وسائط docker run المعزولة. مفصولة لتُختبر دون تشغيل حاوية. */
export function sandboxArgs(image: string, workDir: string, command: string, args: string[]): string[] {
  return [
    'run', '--rm',
    '--network', 'none',
    '--cap-drop', 'ALL',
    '--security-opt', 'no-new-privileges',
    '--pids-limit', '256',
    '--memory', '1g',
    '--cpus', '2',
    '--read-only',
    '--tmpfs', '/tmp:rw,size=256m',
    '--user', '1000:1000',
    '-e', 'HOME=/tmp',
    '-e', 'CI=1',
    '-v', `${workDir}:/work:rw`,
    '-w', '/work',
    image,
    command, ...args
  ]
}

export async function dockerReady(bin: string, timeoutMs = 8_000): Promise<boolean> {
  const result = await spawnCaptured(bin, ['info', '--format', '{{.ServerVersion}}'], { timeoutMs, env: sanitizedEnv() })
  return result.exitCode === 0
}

/** ينسخ المشروع إلى مجلد مؤقت ويشغّل الأمر في حاوية بلا شبكة ثم يحذف النسخة. */
export async function runInSandbox(root: string, command: string, args: string[], timeoutMs: number): Promise<SandboxResult> {
  const image = IMAGES[command]
  if (!image) return { exitCode: null, timedOut: false, output: `no sandbox image for ${command}` }
  const bin = dockerBinary()
  if (!bin) return { exitCode: null, timedOut: false, output: 'docker is not installed' }
  if (!(await dockerReady(bin))) return { exitCode: null, timedOut: false, output: 'docker daemon is not running' }
  const work = await mkdtemp(path.join(tmpdir(), 'octopus-sandbox-'))
  try {
    await cp(root, work, { recursive: true, filter: (source) => !SKIP.has(path.basename(source)) })
    const result = await spawnCaptured(bin, sandboxArgs(image, work, command, args), { timeoutMs, env: sanitizedEnv() })
    return { exitCode: result.exitCode, timedOut: result.timedOut, output: `${result.stdout}${result.stderr}`.slice(-8_000) }
  } finally {
    await rm(work, { recursive: true, force: true })
  }
}
