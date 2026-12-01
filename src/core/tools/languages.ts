/** ربط الامتداد بلغة الكتالوج. */

const EXT: Record<string, string> = {
  js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript',
  ts: 'typescript', tsx: 'typescript', py: 'python', go: 'go', rs: 'rust',
  java: 'java', kt: 'kotlin', scala: 'scala', cs: 'csharp', php: 'php',
  rb: 'ruby', ex: 'elixir', exs: 'elixir', swift: 'swift', c: 'c', h: 'c',
  cpp: 'cpp', cc: 'cpp', hpp: 'cpp', dart: 'dart', lua: 'lua', pl: 'perl',
  r: 'r', hs: 'haskell', clj: 'clojure', zig: 'zig', sh: 'bash', bash: 'bash',
  ps1: 'powershell', sql: 'sql', sol: 'solidity', jl: 'julia', groovy: 'groovy',
  m: 'objc', mm: 'objc', erl: 'erlang', fs: 'fsharp', nim: 'nim', ml: 'ocaml',
  vb: 'vbnet', html: 'html', htm: 'html', css: 'css', scss: 'css', yml: 'yaml',
  yaml: 'yaml', xml: 'xml', graphql: 'graphql', gql: 'graphql', tf: 'hcl'
}

export function languageFromPath(file: string): string | null {
  const base = file.split('/').pop() ?? file
  if (base === 'Dockerfile' || base.startsWith('Dockerfile.')) return 'docker'
  const ext = base.includes('.') ? base.split('.').pop()!.toLowerCase() : ''
  return EXT[ext] ?? null
}
