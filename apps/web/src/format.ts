import { currentLocale } from './i18n'

const cache = new Map<string, Intl.NumberFormat | Intl.DateTimeFormat>()

function numberFmt(key: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const id = `${currentLocale()}|n|${key}`
  let fmt = cache.get(id) as Intl.NumberFormat | undefined
  if (!fmt) cache.set(id, (fmt = new Intl.NumberFormat(currentLocale(), options)))
  return fmt
}

/** Intl.DateTimeFormat for the current UI language, cached per language. */
export function dateFormatter(key: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const id = `${currentLocale()}|d|${key}`
  let fmt = cache.get(id) as Intl.DateTimeFormat | undefined
  if (!fmt) cache.set(id, (fmt = new Intl.DateTimeFormat(currentLocale(), options)))
  return fmt
}

/** 123456 -> "1 234,56 €" (ru) or "€1,234.56" (en) */
export function formatMoney(cents: number): string {
  return numberFmt('money', { style: 'currency', currency: 'EUR' }).format(cents / 100)
}

export function formatDate(iso: string): string {
  return dateFormatter('medium', { dateStyle: 'medium' }).format(new Date(iso))
}

/** "30 нояб." / "30 Nov" */
export function formatShortDate(iso: string): string {
  return dateFormatter('short', { day: 'numeric', month: 'short' }).format(new Date(iso))
}
/** Parses "1 234,56", "1234.56" or "-12" into cents. Returns null if it is not a number. */
export function parseMoney(input: string): number | null {
  let cleaned = input.replace(/[\s €]/g, '')
  // "1,234.56" or "1.234,56": the last separator is the decimal one, the other groups thousands
  if (cleaned.includes(',') && cleaned.includes('.')) {
    cleaned =
      cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.') ? cleaned.replace(/\./g, '') : cleaned.replace(/,/g, '')
  }
  cleaned = cleaned.replace(',', '.')
  if (cleaned === '' || !/^-?\d+(\.\d{0,2})?$/.test(cleaned)) return null
  return Math.round(parseFloat(cleaned) * 100)
}

/** cents -> "1234,56" (ru) or "1234.56" (en) for an input field */
export function centsToInput(cents: number): string {
  const text = (cents / 100).toFixed(2)
  return currentLocale().startsWith('ru') ? text.replace('.', ',') : text
}

/** "2027-03" -> "март 2027" / "March 2027" */
export function formatMonth(ym: string): string {
  return dateFormatter('monthYear', { month: 'long', year: 'numeric' })
    .format(new Date(`${ym}-01T00:00`))
    .replace(/\s*г\.$/, '')
}

/** "2027-03" -> "мар. 27" / "Mar 27", for chart axes */
export function formatMonthShort(ym: string): string {
  return dateFormatter('monthShortYear', { month: 'short', year: '2-digit' }).format(new Date(`${ym}-01T00:00`))
}

/** 18000000 -> "180 тыс. €" / "€180K", for chart axes */
export function formatMoneyCompact(cents: number): string {
  return numberFmt('moneyCompact', { style: 'currency', currency: 'EUR', notation: 'compact', maximumFractionDigits: 1 }).format(cents / 100)
}
