import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { cn } from '@/lib/utils'
import { api, type MonthSummary } from '../api'
import { formatMoney } from '../format'
import { MonthField } from './MonthField'
import { categoryLabel, currentMonth, rootCategoryId, useCategories } from '../queries'

export function MonthSummaryCard() {
  const { t } = useTranslation()
  const [month, setMonth] = useState(currentMonth())
  const categories = useCategories()
  const summary = useQuery({
    queryKey: ['summary', month],
    queryFn: () => api.get<MonthSummary>(`/reports/month?month=${month}`),
  })
  const s = summary.data

  // Roll sub-categories up into their parent for the overview.
  const totals = new Map<number | null, number>()
  for (const row of s?.by_category ?? []) {
    const root = rootCategoryId(categories.data, row.category_id)
    totals.set(root, (totals.get(root) ?? 0) + row.total_cents)
  }
  const top = [...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)
  const max = top[0]?.[1] ?? 1
  const name = (id: number | null) =>
    id === null ? t('tx.noCategory') : categoryLabel(categories.data, id)
  const saved = s ? s.savings_in_cents - s.savings_out_cents : 0
  const left = s ? s.income_cents - s.expense_cents - s.debt_principal_cents - saved : 0

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('dashboard.month')}</CardTitle>
        <CardAction>
          <MonthField className="w-48" value={month} onChange={(m) => m && setMonth(m)} />
        </CardAction>
      </CardHeader>
      {s && (
        <CardContent className="space-y-5">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
            <Figure label={t('dashboard.income')} value={s.income_cents} className="text-positive" />
            <Figure label={t('dashboard.expense')} value={s.expense_cents} className="text-negative" />
            <Figure label={t('dashboard.principal')} value={s.debt_principal_cents} />
            <Link to={`/transactions?month=${month}&kind=savings`} className="rounded-md hover:opacity-80">
              <Figure label={t('dashboard.toSavings')} value={saved}
                hint={s.savings_out_cents > 0
                  ? t('dashboard.savingsNet', { in: formatMoney(s.savings_in_cents), out: formatMoney(s.savings_out_cents) })
                  : undefined} />
            </Link>
            <Figure label={t('dashboard.left')} value={left} className={left >= 0 ? 'text-positive' : 'text-negative'} />
          </div>
          <div className="space-y-3">
            {top.map(([id, cents]) => (
              <Link key={id ?? 'none'} className="block space-y-1 rounded-md hover:opacity-80"
                to={id === null ? `/transactions?month=${month}&uncategorized=1` : `/transactions?month=${month}&category=${id}&kind=spending`}>
                <div className="flex justify-between text-sm">
                  <span>{name(id)}</span>
                  <span className="tabular-nums">{formatMoney(cents)}</span>
                </div>
                <Progress value={(cents / max) * 100}
                  className={cn(id === null && '[&>[data-slot=progress-indicator]]:bg-warning')} />
              </Link>
            ))}
            {top.length === 0 && (
              <p className="text-muted-foreground text-sm">
                {t('dashboard.noData')} <Link className="underline" to="/import">{t('nav.import')}</Link>
              </p>
            )}
          </div>
        </CardContent>
      )}
      {s && s.uncategorized_count > 0 && (
        <CardFooter>
          <Button asChild variant="outline" size="sm">
            <Link to={`/transactions?month=${month}&uncategorized=1`}>
              {t('dashboard.uncategorized', { count: s.uncategorized_count })}
            </Link>
          </Button>
        </CardFooter>
      )}
    </Card>
  )
}

function Figure({ label, value, hint, className = '' }: { label: string; value: number; hint?: string; className?: string }) {
  return (
    <div>
      <div className="text-muted-foreground text-xs">{label}</div>
      <div className={`text-lg font-semibold tabular-nums ${className}`}>{formatMoney(value)}</div>
      {hint && <div className="text-muted-foreground text-xs tabular-nums">{hint}</div>}
    </div>
  )
}
