/** مجلدات تثبيت معروفة لأدوات الفحص على ويندوز، تُضاف إلى PATH عند البحث (لا تُنفَّذ إلا بأسماء القائمة). */

import path from 'node:path'

export function knownToolDirs(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env): string[] {
  if (platform !== 'win32') return []
  const local = env.LOCALAPPDATA ?? ''
  const program = env.ProgramFiles ?? 'C:\Program Files'
  return [
    local && path.win32.join(local, 'Microsoft', 'WinGet', 'Links'),
    local && path.win32.join(local, 'Programs', 'DockerDesktop', 'resources', 'bin'),
    path.win32.join(program, 'Docker', 'Docker', 'resources', 'bin')
  ].filter(Boolean) as string[]
}
