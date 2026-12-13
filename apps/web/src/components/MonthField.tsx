import { CalendarIcon, X } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { MonthPicker } from '@/components/ui/monthpicker'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'

const monthShort = new Intl.DateTimeFormat('ru-RU', { month: 'short' })
const monthLong = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric' })

/** "2026-11" -> Date(2026, 10) */
function toDate(value: string): Date | undefined {
  const m = /^(\d{4})-(\d{2})$/.exec(value)
  return m ? new Date(Number(m[1]), Number(m[2]) - 1) : undefined
}

/** Date(2026, 9) -> "Октябрь 2026" */
function formatMonth(date: Date): string {
  const text = monthLong.format(date).replace(/\s*г\.$/, '')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function toValue(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

/**
 * Month selector: a button that opens the shadcn MonthPicker in a Popover.
 * Value is "YYYY-MM" (or "" for "all months" when `clearable`).
 */
export function MonthField({
  value,
  onChange,
  clearable,
  className,
}: {
  value: string
  onChange: (value: string) => void
  clearable?: boolean
  className?: string
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [today] = useState(() => new Date())
  const selected = toDate(value)
  const label = selected ? formatMonth(selected) : t('tx.allMonths')

  return (
    <div className={cn('flex items-center gap-1', className)}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button variant="outline" className={cn('flex-1 justify-start font-normal', !selected && 'text-muted-foreground')}>
            <CalendarIcon />
            <span>{label}</span>
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="start">
          <MonthPicker
            // remount when the value changes so the picker opens on the selected year
            key={value}
            selectedMonth={selected}
            maxDate={today}
            callbacks={{ monthLabel: (m) => monthShort.format(new Date(2000, m.number)).replace('.', '') }}
            onMonthSelect={(date) => {
              onChange(toValue(date))
              setOpen(false)
            }}
          />
        </PopoverContent>
      </Popover>
      {clearable && selected && (
        <Button variant="ghost" size="icon" onClick={() => onChange('')} aria-label={t('tx.allMonths')}>
          <X />
        </Button>
      )}
    </div>
  )
}
