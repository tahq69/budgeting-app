const money = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'EUR' })
const dateFmt = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium' })
const shortDateFmt = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' })

/** 123456 -> "1 234,56 €" */
export function formatMoney(cents: number): string {
  return money.format(cents / 100)
}

export function formatDate(iso: string): string {
  return dateFmt.format(new Date(iso))
}

/** "30 нояб." */
export function formatShortDate(iso: string): string {
  return shortDateFmt.format(new Date(iso))
}

/** Parses "1 234,56", "1234.56" or "-12" into cents. Returns null if it is not a number. */
export function parseMoney(input: string): number | null {
  const cleaned = input.replace(/[\s €]/g, '').replace(',', '.')
  if (cleaned === '' || !/^-?\d+(\.\d{0,2})?$/.test(cleaned)) return null
  return Math.round(parseFloat(cleaned) * 100)
}

/** cents -> "1234,56" for an input field */
export function centsToInput(cents: number): string {
  return (cents / 100).toFixed(2).replace('.', ',')
}
