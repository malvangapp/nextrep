import { useState } from 'react'
import { num } from '../util'

interface Props {
  value?: number
  placeholder?: string
  onChange: (v: number | undefined) => void
  decimal?: boolean
}

/** Numeric input that keeps the raw text while typing (so "2," or "2." works). */
export default function NumInput({ value, placeholder, onChange, decimal }: Props) {
  const [text, setText] = useState(value != null ? String(value) : '')
  return (
    <input
      className="num"
      inputMode={decimal ? 'decimal' : 'numeric'}
      placeholder={placeholder}
      value={text}
      onFocus={(e) => e.target.select()}
      onChange={(e) => {
        setText(e.target.value)
        onChange(num(e.target.value))
      }}
    />
  )
}
