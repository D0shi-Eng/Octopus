/** استنتاج اللغات والأطر من الملفات وملفات البيان. */

import { readFile } from 'node:fs/promises'
import { resolveInside } from '../util/path'
import type { FileEntry, StackProfile } from '../domain/events'

const DEP_MAP: Record<string, string> = {
  react: 'react', vue: 'vue', '@angular/core': 'angular', svelte: 'svelte', next: 'nextjs',
  nuxt: 'nuxt', express: 'express', '@nestjs/core': 'nestjs', electron: 'electron',
  '@tauri-apps/api': 'tauri', graphql: 'graphql', '@grpc/grpc-js': 'grpc', kafkajs: 'kafka',
  mysql2: 'mysql', pg: 'postgres', mongodb: 'mongodb', mongoose: 'mongodb', redis: 'redis', ioredis: 'redis'
}

export async function detectStack(root: string, files: FileEntry[]): Promise<StackProfile> {
  const languages = new Set<string>()
  const frameworks = new Set<string>()
  const packageManagers = new Set<string>()
  const signals: string[] = []

  for (const file of files) {
    if (file.language && file.language !== 'docker') languages.add(file.language)
    const base = file.path.split('/').pop() ?? ''
    if (base === 'package.json') packageManagers.add('npm')
    if (base === 'go.mod') { languages.add('go'); packageManagers.add('go') }
    if (base === 'Cargo.toml') { languages.add('rust'); packageManagers.add('cargo') }
    if (base === 'requirements.txt' || base === 'pyproject.toml') { languages.add('python'); packageManagers.add('pip') }
    if (base === 'composer.json') { languages.add('php'); packageManagers.add('composer') }
    if (base === 'Gemfile') { languages.add('ruby'); packageManagers.add('bundler') }
    if (base === 'Dockerfile' || base.startsWith('Dockerfile')) frameworks.add('docker')
    if (base === 'docker-compose.yml' || base === 'compose.yml') frameworks.add('docker')
    if (file.path.startsWith('.github/workflows/')) frameworks.add('github-actions')
    if (file.path.endsWith('.tf')) frameworks.add('terraform')
    if (base === 'nginx.conf') frameworks.add('nginx')
    if (base.startsWith('next.config')) frameworks.add('nextjs')
    if (base === 'angular.json') frameworks.add('angular')
    if (base === 'pubspec.yaml') frameworks.add('flutter')
    if (file.path.includes('k8s/') || file.path.startsWith('charts/')) frameworks.add('kubernetes')
  }

  const pkg = files.find((file) => file.path === 'package.json')
  if (pkg) {
    try {
      const pkgAbs = resolveInside(root, pkg.path)
      if (!pkgAbs) return { languages: [...languages].sort(), frameworks: [...frameworks].sort(), packageManagers: [...packageManagers].sort(), signals }
      const json = JSON.parse(await readFile(pkgAbs, 'utf8')) as {
        dependencies?: Record<string, string>
        devDependencies?: Record<string, string>
      }
      for (const name of Object.keys({ ...json.dependencies, ...json.devDependencies })) {
        const framework = DEP_MAP[name]
        if (framework) frameworks.add(framework)
      }
      signals.push('package.json')
    } catch {
      signals.push('package.json-unreadable')
    }
  }
  if (languages.size === 0 && frameworks.size === 0) signals.push('unknown-stack')
  return {
    languages: [...languages].sort(),
    frameworks: [...frameworks].sort(),
    packageManagers: [...packageManagers].sort(),
    signals
  }
}
