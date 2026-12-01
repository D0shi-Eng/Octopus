/** درجات الخطورة المعتمدة في التقارير والفرز. */

export const SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'] as const

export type Severity = (typeof SEVERITIES)[number]

export function isSeverity(value: string): value is Severity {
  return (SEVERITIES as readonly string[]).includes(value)
}

export type SeverityFilter = Severity | 'all'

/** كل زر تصفية، بما فيها «الكل»، يحمل حالة ضغط واحدة ظاهرة. */
export function filterChoices(current: SeverityFilter): Array<{ id: SeverityFilter; active: boolean }> {
  return (['all', ...SEVERITIES] as const).map((id) => ({ id, active: id === current }))
}
