/** البحث عن الأمر في PATH والمسارات الشائعة، مع لواحق ويندوز. */

import path from 'node:path'

export function candidateNames(command: string, platform: NodeJS.Platform): string[] {
  if (platform === 'win32') return [`${command}.cmd`, `${command}.exe`, `${command}.bat`, command]
  return [command]
}

export function findInPath(options: {
  names: string[]
  pathEnv: string
  extraDirs: string[]
  platform: NodeJS.Platform
  exists: (full: string) => boolean
}): string | null {
  const pathFor = options.platform === 'win32' ? path.win32 : path
  const separator = options.platform === 'win32' ? ';' : ':'
  const dirs = [...options.extraDirs, ...options.pathEnv.split(separator)].map((dir) => dir.trim()).filter(Boolean)
  const seen = new Set<string>()
  for (const dir of dirs) {
    for (const name of options.names) {
      for (const fileName of candidateNames(name, options.platform)) {
        const full = pathFor.join(dir, fileName)
        if (seen.has(full)) continue
        seen.add(full)
        if (options.exists(full)) return full
      }
    }
  }
  return null
}

/** مخرجات where.exe أو which، سطراً سطراً. */
export function parseLocatorOutput(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('INFO:'))
}
