/** مطابقة أنماط تدعم ** و * و {a,b} بلا مكتبة إضافية. */

function expandBraces(glob: string): string[] {
  const match = /\{([^{}]+)\}/.exec(glob)
  if (!match || match.index === undefined) return [glob]
  const options = match[1].split(',')
  return options.flatMap((option) =>
    expandBraces(glob.slice(0, match.index) + option + glob.slice(match.index + match[0].length))
  )
}

function toRegExp(glob: string): RegExp {
  let pattern = ''
  let i = 0
  while (i < glob.length) {
    if (glob.slice(i, i + 3) === '**/') {
      pattern += '(?:.*/)?'
      i += 3
      continue
    }
    if (glob.slice(i, i + 2) === '**') {
      pattern += '.*'
      i += 2
      continue
    }
    const ch = glob[i]
    if (ch === '*') pattern += '[^/]*'
    else if (ch === '?') pattern += '[^/]'
    else if ('\\.+^$|()[]'.includes(ch)) pattern += `\\${ch}`
    else pattern += ch
    i++
  }
  return new RegExp(`^${pattern}$`)
}

export function matchGlob(glob: string, file: string): boolean {
  const normalized = file.replace(/\\/g, '/')
  return expandBraces(glob).some((item) => toRegExp(item).test(normalized))
}

export function matchAnyGlob(globs: string[], file: string): boolean {
  return globs.some((glob) => matchGlob(glob, file))
}
