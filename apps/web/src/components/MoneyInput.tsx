import { useState } from 'react'
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from '@/components/ui/input-group'
import { centsToInput, parseMoney } from '../format'

/** Euro amount input that accepts "1 234,56" and reports cents (or null when invalid). */
export function MoneyInput({
  id,
  value,
  onChange,
  required,
}: {
  id?: string
  value: number | null
  onChange: (cents: number | null) => void
  required?: boolean
}) {
  const [text, setText] = useState(value === null ? '' : centsToInput(value))
  const invalid = text !== '' && parseMoney(text) === null
  return (
    <InputGroup>
      <InputGroupInput
        id={id}
        inputMode="decimal"
        required={required}
        aria-invalid={invalid || undefined}
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          onChange(parseMoney(e.target.value))
        }}
      />
      <InputGroupAddon align="inline-end">
        <InputGroupText>€</InputGroupText>
      </InputGroupAddon>
    </InputGroup>
  )
}
