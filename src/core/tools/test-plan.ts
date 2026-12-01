/** اكتشاف أوامر الاختبار والفحص التي يملكها المشروع نفسه. */

import { readFile } from 'node:fs/promises'
import { resolveInside } from '../util/path'
import type { FileEntry } from '../domain/events'

export interface PlannedCommand {
  id: string
  command: string
  args: string[]
}

export async function detectChecks(root: string, files: FileEntry[]): Promise<PlannedCommand[]> {
  const commands: PlannedCommand[] = []
  if (files.some((file) => file.path === 'package.json')) {
    try {
      const pkgAbs = resolveInside(root, 'package.json')
      if (!pkgAbs) return commands
      const json = JSON.parse(await readFile(pkgAbs, 'utf8')) as { scripts?: Record<string, string> }
      const scripts = json.scripts ?? {}
      if (scripts.test && !/no test specified/i.test(scripts.test)) commands.push({ id: 'npm-test', command: 'npm', args: ['test', '--silent'] })
      if (scripts.lint) commands.push({ id: 'npm-lint', command: 'npm', args: ['run', 'lint'] })
      if (scripts.typecheck) commands.push({ id: 'npm-typecheck', command: 'npm', args: ['run', 'typecheck'] })
    } catch {
      /* البيان غير صالح */
    }
  }
  if (files.some((file) => file.path === 'go.mod')) commands.push({ id: 'go-test', command: 'go', args: ['test', './...'] })
  if (files.some((file) => file.path === 'Cargo.toml')) commands.push({ id: 'cargo-test', command: 'cargo', args: ['test'] })
  if (files.some((file) => file.path === 'pyproject.toml' || file.path === 'pytest.ini')) {
    commands.push({ id: 'pytest', command: 'python3', args: ['-m', 'pytest', '-q'] })
  }
  return commands.slice(0, 3)
}
