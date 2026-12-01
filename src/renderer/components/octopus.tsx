/** أخطبوط هندسي. الأذرع تتحرك أسرع في مرحلة الإصلاح. */

export function Octopus({ working = false }: { working?: boolean }) {
  const arms = [
    'M78 92 C48 110 36 150 58 182',
    'M88 98 C62 130 70 168 92 190',
    'M100 102 C96 140 108 170 124 188',
    'M112 98 C140 132 150 166 132 190',
    'M122 92 C156 112 170 150 146 180',
    'M70 100 C40 128 30 160 48 176',
    'M130 100 C162 126 176 158 158 174',
    'M100 108 C100 146 100 166 100 196'
  ]
  return (
    <svg className={working ? 'octopus working' : 'octopus'} viewBox="0 0 200 210" aria-hidden="true">
      {arms.map((d, index) => (
        <path key={d} className="tentacle" d={d} fill="none" stroke="var(--coral)" strokeWidth={index === 7 ? 7 : 8} strokeLinecap="round" style={{ animationDelay: `${index * 0.12}s` }} />
      ))}
      <ellipse className="head" cx="100" cy="78" rx="46" ry="40" fill="var(--coral)" />
      <ellipse cx="84" cy="74" rx="7" ry="8" fill="#1c2420" />
      <ellipse cx="116" cy="74" rx="7" ry="8" fill="#1c2420" />
      <circle cx="86" cy="72" r="2" fill="#f4efe6" />
      <circle cx="118" cy="72" r="2" fill="#f4efe6" />
    </svg>
  )
}
