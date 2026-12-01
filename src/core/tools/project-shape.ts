/** يميّز مجلد مشروع واحد عن مجلد أب أو مجلد فارغ قبل أي فحص. */

import { readdir } from 'node:fs/promises'
import path from 'node:path'
import type { ProjectShape } from '../../shared/project-shape'
import { realRoot } from '../util/path'

const SKIP = new Set(['.git', '.octopus', 'node_modules', 'dist', 'build', 'out', '.next', '.nuxt', 'coverage', 'target'])
const MARKERS = new Set([
  'package.json', 'cargo.toml', 'go.mod', 'pyproject.toml', 'requirements.txt', 'pipfile',
  'composer.json', 'gemfile', 'pom.xml', 'build.gradle', 'build.gradle.kts',
  'pubspec.yaml', 'mix.exs', 'cmakelists.txt', 'deno.json', 'deno.jsonc', 'stack.yaml'
])
const SOURCE = new Set(['js', 'jsx', 'ts', 'tsx', 'mjs', 'cjs', 'py', 'go', 'rs', 'java', 'kt', 'php', 'rb', 'cs', 'cpp', 'c', 'h', 'swift', 'vue', 'svelte'])

export type { ProjectShape } from '../../shared/project-shape'

export async function assessProjectFolder(root: string): Promise<ProjectShape> {
  const base = realRoot(root)
  const name = path.basename(root)
  if (!base) {
    return shape('not-project', name, [], 'اختر مجلدًا، لا ملفًا.', 'Choose a folder, not a file.')
  }
  let entries
  try {
    entries = await readdir(base, { withFileTypes: true })
  } catch {
    return shape('not-project', path.basename(base), [], 'تعذّرت قراءة المجلد.', 'The folder could not be read.')
  }
  const visible = entries.filter((entry) => !SKIP.has(entry.name))
  if (visible.length === 0) {
    return shape('empty', path.basename(base), [], 'المجلد فارغ. اختر مجلد المشروع نفسه.', 'This folder is empty. Choose the project folder itself.')
  }
  const files = visible.filter((entry) => entry.isFile())
  if (files.some((entry) => isProjectFile(entry.name))) {
    return shape('project', path.basename(base), [], 'مجلد مشروع واحد.', 'One project folder.')
  }
  const children: string[] = []
  for (const entry of visible) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue
    if (await childLooksLikeProject(path.join(base, entry.name))) children.push(entry.name)
  }
  if (children.length > 0) {
    const listed = children.slice(0, 8).join('، ')
    const listedEn = children.slice(0, 8).join(', ')
    return shape(
      'parent',
      path.basename(base),
      children,
      `هذا المجلد أب لمشاريع داخلية (${listed}) وليس مشروعًا واحدًا. اختر مجلد المشروع نفسه.`,
      `This folder is a parent of nested projects (${listedEn}), not one project. Choose the project folder itself.`
    )
  }
  return shape(
    'not-project',
    path.basename(base),
    [],
    'لا ملفات مشروع في هذا المجلد. اختر مجلد المشروع نفسه.',
    'This folder has no project files. Choose the project folder itself.'
  )
}

function shape(kind: ProjectShape['kind'], name: string, children: string[], messageAr: string, messageEn: string): ProjectShape {
  return { kind, name, children, messageAr, messageEn }
}

function isProjectFile(name: string): boolean {
  const lower = name.toLowerCase()
  if (MARKERS.has(lower)) return true
  if (lower.endsWith('.csproj') || lower.endsWith('.sln')) return true
  const ext = lower.includes('.') ? lower.slice(lower.lastIndexOf('.') + 1) : ''
  return SOURCE.has(ext)
}

async function childLooksLikeProject(dir: string): Promise<boolean> {
  try {
    const entries = await readdir(dir, { withFileTypes: true })
    return entries.some((entry) => entry.isFile() && isProjectFile(entry.name))
  } catch {
    return false
  }
}
