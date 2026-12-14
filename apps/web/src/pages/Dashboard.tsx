import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { api, type Debt, type PayoffPlan, type RecurringReport, type SavingsPot } from '../api'
import { ForecastCard } from '../components/ForecastCard'
import { MonthSummaryCard } from '../components/MonthSummaryCard'
import { PageHeader } from '../components/PageHeader'
import { formatMoney, formatMonth, formatShortDate } from '../format'
import { useAccounts } from '../queries'

export function Dashboard() {
  const { t } = useTranslation()
  const accounts = useAccounts()
  const debts = useQuery({ queryKey: ['debts'], queryFn: () => api.get<Debt[]>('/debts') })
  const plan = useQuery({ queryKey: ['debts', 'plan'], queryFn: () => api.get<PayoffPlan>('/debts/plan') })
  const recurring = useQuery({ queryKey: ['recurring', 'current'], queryFn: () => api.get<RecurringReport>('/recurring') })
  const upcoming = (recurring.data?.items ?? [])
    .filter((i) => !i.hidden && (i.month.status === 'due' || i.month.status === 'overdue'))
    .sort((a, b) => (a.month.next_on ?? '').localeCompare(b.month.next_on ?? ''))
  const chosen = plan.data?.strategies.find((r) => r.strategy === plan.data?.strategy)
  const [year] = useState(() => new Date().getFullYear())
  const savings = useQuery({
    queryKey: ['savings', year],
    queryFn: () => api.get<SavingsPot[]>(`/reports/savings?year=${year}`),
  })
  const pots = savings.data ?? []
  const potIds = new Set(pots.map((p) => p.account_id))

  const active = (accounts.data ?? []).filter((a) => !a.is_archived && a.type !== 'loan')
  const openDebts = (debts.data ?? []).filter((d) => !d.is_closed)
  const cash = active.reduce((s, a) => s + a.balance_cents, 0)
  const balance = (d: Debt) => d.estimated_balance_cents ?? d.current_balance_cents
  const debtTotal = openDebts.reduce((s, d) => s + balance(d), 0)
  const minimum = openDebts.reduce((s, d) => s + d.minimum_payment_cents, 0)

  return (
    <div className="space-y-6">
      <PageHeader title={t('nav.dashboard')} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label={t('dashboard.totalDebt')} value={formatMoney(debtTotal)} className="text-negative" />
        <Stat label={t('dashboard.monthlyMinimum')} value={formatMoney(minimum)} />
        {chosen && plan.data!.debts.length > 0 && (
          <Stat label={`${t('dashboard.debtFree')} · ${t(`debts.plan.strategies.${chosen.strategy}`)}`}
            value={chosen.debt_free_month ? formatMonth(chosen.debt_free_month) : t('debts.plan.never')} />
        )}
        <Stat label={t('dashboard.netWorth')} value={formatMoney(cash)} className={cash < 0 ? 'text-negative' : 'text-positive'} />
      </div>

      <MonthSummaryCard />

      <ForecastCard />

      <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle><Link to="/debts" className="hover:underline">{t('dashboard.debts')}</Link></CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {openDebts.length === 0 && <p className="text-muted-foreground text-sm">{t('dashboard.noDebts')}</p>}
            {openDebts.map((d) => {
              const paid = d.original_amount_cents - balance(d)
              const pct = d.original_amount_cents ? Math.round((paid / d.original_amount_cents) * 100) : 0
              return (
                <div key={d.id} className="space-y-1">
                  <div className="flex justify-between text-sm">
                    <span>{d.name}</span>
                    <span>{formatMoney(balance(d))}</span>
                  </div>
                  <Progress value={pct} className="[&>[data-slot=progress-indicator]]:bg-positive" />
                </div>
              )
            })}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle><Link to="/savings" className="hover:underline">{t('dashboard.savings')}</Link></CardTitle>
            <CardDescription>{t('dashboard.savingsHint', { year })}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {pots.length === 0 && <p className="text-muted-foreground text-sm">{t('dashboard.noSavings')}</p>}
            {pots.map((p) => (
              <div key={p.account_id} className="text-sm">
                <div className="flex justify-between gap-2">
                  <Link to={`/transactions?account=${p.account_id}&month=all`} className="hover:underline">{p.name}</Link>
                  <span className="font-medium tabular-nums">{formatMoney(p.balance_cents)}</span>
                </div>
                <div className="text-muted-foreground flex justify-between gap-2 text-xs">
                  <span className="text-positive">{t('dashboard.depositedIn', { amount: formatMoney(p.deposited_cents), year })}</span>
                  {p.withdrawn_cents > 0 && <span>{t('dashboard.withdrawn', { amount: formatMoney(p.withdrawn_cents) })}</span>}
                </div>
              </div>
            ))}
            {pots.length > 1 && (
              <div className="flex justify-between border-t pt-2 text-sm font-medium">
                <span>{t('dashboard.total')}</span>
                <span className="tabular-nums">{formatMoney(pots.reduce((s, p) => s + p.balance_cents, 0))}</span>
              </div>
            )}
          </CardContent>
        </Card>
        {recurring.data && recurring.data.items.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle><Link to="/recurring" className="hover:underline">{t('dashboard.recurring')}</Link></CardTitle>
              <CardDescription>
                {recurring.data.remaining_cents > 0
                  ? t('dashboard.recurringLeft', { amount: formatMoney(recurring.data.remaining_cents) })
                  : t('dashboard.recurringDone')}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {upcoming.slice(0, 5).map((i) => (
                <div key={i.key} className="flex justify-between gap-2 text-sm">
                  <span className="min-w-0 truncate">
                    <span className={i.month.status === 'overdue' ? 'text-amber-700 dark:text-amber-300' : 'text-muted-foreground'}>
                      {formatShortDate(i.month.next_on!)}
                    </span>{' '}
                    {i.name}
                  </span>
                  <span className="font-medium tabular-nums">{formatMoney(i.month.remaining_cents)}</span>
                </div>
              ))}
            </CardContent>
          </Card>
        )}
        <Card>
          <CardHeader>
            <CardTitle><Link to="/accounts" className="hover:underline">{t('dashboard.accounts')}</Link></CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {active.length === 0 && <p className="text-muted-foreground text-sm">{t('dashboard.noAccounts')}</p>}
            {active.filter((a) => !potIds.has(a.id)).map((a) => (
              <div key={a.id} className="flex justify-between text-sm">
                <span>{a.name}</span>
                <span className="font-medium">{formatMoney(a.balance_cents)}</span>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}

function Stat({ label, value, className = '' }: { label: string; value: string; className?: string }) {
  return (
    <Card className="gap-1 py-4">
      <CardHeader className="px-4">
        <CardDescription>{label}</CardDescription>
        <CardTitle className={`text-2xl tabular-nums ${className}`}>{value}</CardTitle>
      </CardHeader>
    </Card>
  )
}
