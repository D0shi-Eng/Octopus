/** فرق موحّد وتطبيقه. البحث عن السياق يمنع الكتابة في موضع خاطئ. */

export interface DiffLine {
  kind: 'context' | 'add' | 'del'
  text: string
}

interface Hunk {
  oldStart: number
  lines: DiffLine[]
}

interface FileLines {
  lines: string[]
  trailingNewline: boolean
}

function splitLines(content: string): FileLines {
  const trailingNewline = content.endsWith('\n')
  const lines = content.split('\n')
  if (trailingNewline) lines.pop()
  return { lines, trailingNewline }
}

function joinLines(file: FileLines): string {
  const body = file.lines.join('\n')
  return file.trailingNewline ? `${body}\n` : body
}

function lcs(a: string[], b: string[]): number[][] {
  const table: number[][] = Array.from({ length: a.length + 1 }, () => Array(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1])
    }
  }
  return table
}

export function diffLines(before: string, after: string): DiffLine[] {
  const a = splitLines(before).lines
  const b = splitLines(after).lines
  if (a.length * b.length > 250_000) return indexDiff(a, b)
  const table = lcs(a, b)
  const out: DiffLine[] = []
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      out.push({ kind: 'context', text: a[i] })
      i++
      j++
    } else if (table[i + 1][j] >= table[i][j + 1]) out.push({ kind: 'del', text: a[i++] })
    else out.push({ kind: 'add', text: b[j++] })
  }
  while (i < a.length) out.push({ kind: 'del', text: a[i++] })
  while (j < b.length) out.push({ kind: 'add', text: b[j++] })
  return out
}

function indexDiff(a: string[], b: string[]): DiffLine[] {
  const out: DiffLine[] = []
  const max = Math.max(a.length, b.length)
  for (let i = 0; i < max; i++) {
    if (a[i] === b[i]) {
      if (a[i] !== undefined) out.push({ kind: 'context', text: a[i] })
    } else {
      if (a[i] !== undefined) out.push({ kind: 'del', text: a[i] })
      if (b[i] !== undefined) out.push({ kind: 'add', text: b[i] })
    }
  }
  return out
}

function toHunks(lines: DiffLine[]): Hunk[] {
  const changed = lines.flatMap((line, index) => (line.kind === 'context' ? [] : [index]))
  if (changed.length === 0) return []
  const ranges: Array<[number, number]> = []
  for (const index of changed) {
    const start = Math.max(0, index - 2)
    const end = Math.min(lines.length - 1, index + 2)
    const last = ranges[ranges.length - 1]
    if (last && start <= last[1] + 1) last[1] = Math.max(last[1], end)
    else ranges.push([start, end])
  }
  return ranges.map(([start, end]) => {
    let oldStart = 1
    for (let i = 0; i < start; i++) if (lines[i].kind !== 'add') oldStart++
    return { oldStart, lines: lines.slice(start, end + 1) }
  })
}

export function unifiedDiff(file: string, before: string, after: string): string {
  const hunks = toHunks(diffLines(before, after))
  if (hunks.length === 0) return ''
  const body = hunks
    .map((hunk) => {
      const oldCount = hunk.lines.filter((line) => line.kind !== 'add').length
      const newCount = hunk.lines.filter((line) => line.kind !== 'del').length
      const rows = hunk.lines.map((line) => `${line.kind === 'add' ? '+' : line.kind === 'del' ? '-' : ' '}${line.text}`)
      return [`@@ -${hunk.oldStart},${oldCount} +${hunk.oldStart},${newCount} @@`, ...rows].join('\n')
    })
    .join('\n')
  return `--- a/${file}\n+++ b/${file}\n${body}\n`
}

export function applyUnifiedDiff(original: string, diff: string): { ok: true; text: string } | { ok: false; error: string } {
  const hunks = parseUnified(diff)
  if (!hunks) return { ok: false, error: 'تعذّر قراءة الفرق الموحّد' }
  const file = splitLines(original)
  for (const hunk of hunks) {
    const oldSeq = hunk.lines.filter((line) => line.kind !== 'add').map((line) => line.text)
    const newSeq = hunk.lines.filter((line) => line.kind !== 'del').map((line) => line.text)
    const index = findSequence(file.lines, oldSeq, Math.max(0, hunk.oldStart - 1))
    if (index < 0) return { ok: false, error: 'السياق غير موجود في الملف' }
    file.lines.splice(index, oldSeq.length, ...newSeq)
  }
  return { ok: true, text: joinLines(file) }
}

function findSequence(lines: string[], seq: string[], hint: number): number {
  const matches = (start: number) => seq.every((line, offset) => lines[start + offset] === line)
  if (matches(hint)) return hint
  for (let delta = 1; delta <= 30; delta++) {
    if (hint - delta >= 0 && matches(hint - delta)) return hint - delta
    if (hint + delta + seq.length <= lines.length && matches(hint + delta)) return hint + delta
  }
  for (let i = 0; i <= lines.length - seq.length; i++) if (matches(i)) return i
  return seq.length === 0 ? Math.min(hint, lines.length) : -1
}

function parseUnified(diff: string): Hunk[] | null {
  const hunks: Hunk[] = []
  let current: Hunk | null = null
  for (const row of diff.replace(/\r\n/g, '\n').split('\n')) {
    if (row.startsWith('---') || row.startsWith('+++') || row.startsWith('\\')) continue
    if (row.startsWith('@@')) {
      const match = /@@ -(\d+)/.exec(row)
      if (!match) return null
      current = { oldStart: Number(match[1]), lines: [] }
      hunks.push(current)
      continue
    }
    if (row === '' || !current) continue
    if (row.startsWith('+')) current.lines.push({ kind: 'add', text: row.slice(1) })
    else if (row.startsWith('-')) current.lines.push({ kind: 'del', text: row.slice(1) })
    else if (row.startsWith(' ')) current.lines.push({ kind: 'context', text: row.slice(1) })
  }
  return hunks
}

export function replaceLine(content: string, lineNo: number, nextLine: string): string | null {
  const file = splitLines(content)
  const index = lineNo - 1
  if (index < 0 || index >= file.lines.length || file.lines[index] === nextLine) return null
  file.lines[index] = nextLine
  return joinLines(file)
}
