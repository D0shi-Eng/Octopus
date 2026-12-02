/**
 * محلل معجمي خفيف: يزيل التعليقات مع إبقاء النصوص وأرقام الأسطر كما هي.
 * ليس شجرة نحوية؛ يكفي لفصل الكود عن التعليق قبل أي حكم.
 */

export type LangFamily = 'js' | 'py' | 'go' | 'java' | 'sh' | 'docker' | 'env' | 'other'

const EXT: Record<string, LangFamily> = {
  js: 'js', mjs: 'js', cjs: 'js', jsx: 'js', ts: 'js', tsx: 'js', mts: 'js', cts: 'js',
  py: 'py', go: 'go', java: 'java', sh: 'sh', bash: 'sh'
}

export function familyOf(file: string): LangFamily {
  const base = file.split('/').pop() ?? file
  if (/^Dockerfile(\..*)?$/i.test(base) || base.endsWith('.dockerfile')) return 'docker'
  if (base === '.env' || base.startsWith('.env.')) return 'env'
  const ext = base.includes('.') ? base.split('.').pop()!.toLowerCase() : ''
  return EXT[ext] ?? 'other'
}

/** يعيد الأسطر نفسها بعد استبدال كل تعليق بمسافات، فيبقى ترقيم الأسطر والأعمدة. */
export function stripComments(text: string, family: LangFamily): string[] {
  const hash = family === 'py' || family === 'sh' || family === 'docker' || family === 'env'
  const slash = family === 'js' || family === 'go' || family === 'java'
  if (!hash && !slash) return text.split('\n')
  let out = ''
  let quote: string | null = null
  let block = false
  let line = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    const next = text[i + 1]
    if (ch === '\n') {
      line = false
      out += ch
      if (quote && quote !== '`' && quote !== '"""' && quote !== "'''") quote = null
      continue
    }
    if (line || block) {
      if (block && ch === '*' && next === '/') {
        block = false
        out += '  '
        i++
        continue
      }
      out += ' '
      continue
    }
    if (quote) {
      if (ch === '\\') {
        out += ch + (next ?? '')
        i++
        continue
      }
      if (quote.length === 3 ? text.startsWith(quote, i) : ch === quote) {
        out += quote
        i += quote.length - 1
        quote = null
        continue
      }
      out += ch
      continue
    }
    if (family === 'py' && (text.startsWith('"""', i) || text.startsWith("'''", i))) {
      quote = text.slice(i, i + 3)
      out += quote
      i += 2
      continue
    }
    if (ch === '"' || ch === "'" || (ch === '`' && (family === 'js' || family === 'go'))) {
      quote = ch
      out += ch
      continue
    }
    if (hash && ch === '#') {
      line = true
      out += ' '
      continue
    }
    if (slash && ch === '/' && next === '/') {
      line = true
      out += '  '
      i++
      continue
    }
    if (slash && ch === '/' && next === '*') {
      block = true
      out += '  '
      i++
      continue
    }
    out += ch
  }
  return out.split('\n')
}

/** مسار اختبار أو مثال: نتيجته سياقية ولا تُؤكَّد كثغرة إنتاج. */
export function isTestOrFixturePath(file: string): boolean {
  return /(^|\/)(tests?|__tests__|spec|specs|fixtures?|testdata|examples?|mocks?)(\/|$)|\.(test|spec)\.[a-z]+$|(^|\/)test_[^/]+\.py$|_test\.(go|py)$/i.test(file)
}

/** يستبدل محتوى النصوص الحرفية بفراغ، فيبقى الكود فقط (لمعرفة هل المصرف كود أم نص). */
export function stripStrings(line: string): string {
  return line.replace(/(['"`])(?:\\.|(?!\1)[^\\])*\1/g, '""')
}

/** مثل stripStrings لكنه يحفظ الطول: محتوى النص يصير مسافات، فتبقى المواضع صالحة. */
export function blankStrings(line: string): string {
  return line.replace(/(['"`])((?:\\.|(?!\1)[^\\])*)\1/g, (_m, quote: string, body: string) => `${quote}${' '.repeat(body.length)}${quote}`)
}
