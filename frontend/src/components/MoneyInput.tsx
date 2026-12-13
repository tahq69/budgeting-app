import { useState } from 'react'
import { centsToInput, parseMoney } from '../format'

/** Text input for euro amounts that accepts "1 234,56" and reports cents (or null when invalid). */
export function MoneyInput({
  value,
  onChange,
  required,
}: {
  value: number | null
  onChange: (cents: number | null) => void
  required?: boolean
}) {
  const [text, setText] = useState(value === null ? '' : centsToInput(value))
  const invalid = text !== '' && parseMoney(text) === null
  return (
    <label className={`input w-full ${invalid ? 'input-error' : ''}`}>
      <input
        inputMode="decimal"
        required={required}
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          onChange(parseMoney(e.target.value))
        }}
      />
      <span className="text-base-content/50">€</span>
    </label>
  )
}
