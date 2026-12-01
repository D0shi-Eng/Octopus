/** مجلدات تثبيت معروفة للأدوات. لا تُقرأ ملفات الأسرار داخلها. */

import path from 'node:path'

export function officialInstallDirs(env: NodeJS.ProcessEnv, platform: NodeJS.Platform): string[] {
  const pathFor = platform === 'win32' ? path.win32 : path
  const home = env.USERPROFILE || env.HOME || ''
  const local = env.LOCALAPPDATA || ''
  const dirs: string[] = []
  if (home) {
    dirs.push(pathFor.join(home, '.local', 'bin'))
    dirs.push(pathFor.join(home, '.grok', 'bin'))
  }
  if (platform === 'win32' && local) {
    dirs.push(pathFor.join(local, 'Programs', 'OpenAI', 'Codex', 'bin'))
    dirs.push(pathFor.join(local, 'agy', 'bin'))
    dirs.push(pathFor.join(local, 'Programs', 'Barq Harness', 'resources', 'runtime', 'cli', 'bin'))
  }
  return dirs
}

/** مجلد bin العام من ناتج npm prefix -g. على ويندوز البادئة نفسها هي المجلد. */
export function globalBinFromPrefix(prefix: string, platform: NodeJS.Platform): string | null {
  const line = prefix.split(/\r?\n/).map((item) => item.trim()).filter(Boolean).pop() ?? ''
  if (!line) return null
  return platform === 'win32' ? line : path.join(line, 'bin')
}

export async function readNpmGlobalBin(options: {
  platform: NodeJS.Platform
  resolveNpm: () => string | null
  run: (file: string, args: string[]) => Promise<{ exitCode: number | null; stdout: string }>
}): Promise<string | null> {
  const file = options.resolveNpm()
  if (!file) return null
  const result = await options.run(file, ['prefix', '-g'])
  if (result.exitCode !== 0) return null
  return globalBinFromPrefix(result.stdout, options.platform)
}
