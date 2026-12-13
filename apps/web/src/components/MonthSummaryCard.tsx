import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { api, type MonthSummary } from '../api'
import { formatMoney } from '../format'
import { currentMonth, rootCategoryId, useCategories } from '../queries'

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
    id === null ? t('tx.noCategory') : (categories.data?.find((c) => c.id === id)?.name ?? '')

  return (
    <section className="card bg-base-100 shadow lg:col-span-2">
      <div className="card-body">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="card-title">{t('dashboard.month')}</h2>
          <input type="month" className="input input-sm w-40" value={month}
            onChange={(e) => e.target.value && setMonth(e.target.value)} />
        </div>
        {s && (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Figure label={t('dashboard.income')} value={s.income_cents} className="text-success" />
              <Figure label={t('dashboard.expense')} value={s.expense_cents} className="text-error" />
              <Figure label={t('dashboard.principal')} value={s.debt_principal_cents} />
              <Figure label={t('dashboard.left')} value={s.income_cents - s.expense_cents - s.debt_principal_cents}
                className={s.income_cents - s.expense_cents - s.debt_principal_cents >= 0 ? 'text-success' : 'text-error'} />
            </div>
            <div className="mt-2 space-y-2">
              {top.map(([id, cents]) => (
                <Link key={id ?? 'none'} className="block"
                  to={id === null ? `/transactions?month=${month}&uncategorized=1` : `/transactions?month=${month}&category=${id}&kind=spending`}>
                  <div className="flex justify-between text-sm">
                    <span>{name(id)}</span>
                    <span>{formatMoney(cents)}</span>
                  </div>
                  <progress className={`progress w-full ${id === null ? 'progress-warning' : 'progress-primary'}`} value={cents} max={max} />
                </Link>
              ))}
              {top.length === 0 && (
                <p className="text-base-content/60">
                  {t('dashboard.noData')} <Link className="link" to="/import">{t('nav.import')}</Link>
                </p>
              )}
            </div>
            {s.uncategorized_count > 0 && (
              <Link className="btn btn-outline btn-warning btn-sm self-start" to={`/transactions?month=${month}&uncategorized=1`}>
                {t('dashboard.uncategorized', { count: s.uncategorized_count })}
              </Link>
            )}
          </>
        )}
      </div>
    </section>
  )
}

function Figure({ label, value, className = '' }: { label: string; value: number; className?: string }) {
  return (
    <div>
      <div className="text-base-content/60 text-xs">{label}</div>
      <div className={`text-lg font-bold ${className}`}>{formatMoney(value)}</div>
    </div>
  )
}
