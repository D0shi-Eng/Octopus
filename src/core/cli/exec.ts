/** تشغيل الأداة الرسمية بمصفوفة وسائط. بلا صدفة وبلا تمرير مفاتيح API. */

import path from 'node:path'
import { spawnCaptured } from '../tools/spawn-file'
import { candidateNames, findInPath } from './locate'
import { cmdArgsSafe, isCmdShim, resolveNpmShim } from './cmd-shim'
import { accessSync, constants } from 'node:fs'
import type { CliSpec } from './specs'
import type { CliRunResult } from './types'

const STRIP = /^(ANTHROPIC_API_KEY|OPENAI_API_KEY|CODEX_API_KEY|XAI_API_KEY|GEMINI_API_KEY|GOOGLE_API_KEY|DASHSCOPE_API_KEY|DEEPSEEK_API_KEY|ZHIPU_API_KEY|CLAUDE_CODE_OAUTH_TOKEN)$/

export function sanitizedEnv(source: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const next: NodeJS.ProcessEnv = {}
  for (const [key, value] of Object.entries(source)) {
    if (!STRIP.test(key)) next[key] = value
  }
  return next
}

export function invocationAllowed(bin: string, spec: CliSpec): boolean {
  const base = path.basename(bin).toLowerCase()
  const names = spec.binaries.flatMap((name) => [...candidateNames(name, 'win32'), ...candidateNames(name, 'linux')])
  return names.some((name) => name.toLowerCase() === base)
}

export async function runSpec(bin: string, args: string[], timeoutMs: number, cwd?: string, stdin?: string, signal?: AbortSignal): Promise<CliRunResult> {
  if (args.some((arg) => /[\0\r\n]/.test(arg)) || (stdin != null && stdin.includes('\0'))) {
    return { exitCode: null, output: 'وسيط غير مقبول', stdout: '', stderr: 'وسيط غير مقبول', timedOut: false }
  }
  let command = bin
  let finalArgs = args
  if (isCmdShim(bin)) {
    // تجاوز cmd.exe: تشغيل سكربت Node الذي يشير إليه shim مباشرة، فيقتبس Node الوسائط بأمان.
    const resolved = resolveNpmShim(bin, findNode)
    if (resolved) {
      command = resolved.command
      finalArgs = [...resolved.prefix, ...args]
    } else if (!cmdArgsSafe(args)) {
      const message = 'Refused: this CLI is a .cmd script and the prompt contains characters cmd.exe would interpret (" % ! ^ & | < >).'
      return { exitCode: null, output: message, stdout: '', stderr: message, timedOut: false }
    }
  }
  const result = await spawnCaptured(command, finalArgs, { cwd, timeoutMs, env: sanitizedEnv(), stdin, signal })
  return {
    exitCode: result.exitCode,
    stdout: result.stdout.slice(-12_000),
    stderr: result.stderr.slice(-4_000),
    output: `${result.stdout}${result.stderr}`.slice(-12_000),
    timedOut: result.timedOut
  }
}

function findNode(): string | null {
  return findInPath({
    names: ['node'],
    pathEnv: process.env.PATH ?? '',
    extraDirs: process.platform === 'win32' ? [path.join(process.env.ProgramFiles ?? 'C:\Program Files', 'nodejs')] : [],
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
