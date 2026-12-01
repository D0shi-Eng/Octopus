/** قائمة نماذج المزوّد، مع خانة لمعرّف يكتبه المستخدم. */

const CUSTOM = '__custom__'

export function ModelField(props: {
  label: string
  customLabel: string
  models: string[]
  value: string
  onChange: (model: string) => void
}) {
  const known = props.models.includes(props.value)
  const mode = props.models.length === 0 || !known ? CUSTOM : props.value
  return (
    <>
      <label>
        {props.label}
        <select
          value={mode}
          onChange={(event) => {
            const next = event.target.value
            if (next === CUSTOM) props.onChange(known ? '' : props.value)
            else props.onChange(next)
          }}
        >
          {props.models.map((id) => (
            <option key={id} value={id}>{id}</option>
          ))}
          <option value={CUSTOM}>{props.customLabel}</option>
        </select>
      </label>
      {mode === CUSTOM && (
        <label>
          {props.customLabel}
          <input value={props.value} onChange={(event) => props.onChange(event.target.value)} spellCheck={false} />
        </label>
      )}
    </>
  )
}
