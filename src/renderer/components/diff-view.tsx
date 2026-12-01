/** عرض الفرق سطراً سطراً دون إعادة تلوين المسار العربي. */

export function DiffView({ diff }: { diff: string }) {
  return (
    <pre className="diff">
      {diff.split('\n').map((line, index) => {
        const kind = line.startsWith('+') && !line.startsWith('+++') ? 'add' : line.startsWith('-') && !line.startsWith('---') ? 'del' : ''
        return (
          <div key={`${index}-${line}`} className={kind}>
            {line || ' '}
          </div>
        )
      })}
    </pre>
  )
}
