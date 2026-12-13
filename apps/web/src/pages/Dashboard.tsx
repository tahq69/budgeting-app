import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { api, type Account, type Debt } from '../api'
import { MonthSummaryCard } from '../components/MonthSummaryCard'
import { formatMoney } from '../format'

export function Dashboard() {
  const { t } = useTranslation()
  const accounts = useQuery({ queryKey: ['accounts'], queryFn: () => api.get<Account[]>('/accounts') })
  const debts = useQuery({ queryKey: ['debts'], queryFn: () => api.get<Debt[]>('/debts') })

  const active = (accounts.data ?? []).filter((a) => !a.is_archived && a.type !== 'loan')
  const openDebts = (debts.data ?? []).filter((d) => !d.is_closed)
  const cash = active.reduce((s, a) => s + a.balance_cents, 0)
  const debtTotal = openDebts.reduce((s, d) => s + d.current_balance_cents, 0)
  const minimum = openDebts.reduce((s, d) => s + d.minimum_payment_cents, 0)

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">{t('nav.dashboard')}</h1>
      <div className="stats stats-vertical sm:stats-horizontal bg-base-100 w-full shadow">
        <div className="stat">
          <div className="stat-title">{t('dashboard.totalDebt')}</div>
          <div className="stat-value text-error">{formatMoney(debtTotal)}</div>
        </div>
        <div className="stat">
          <div className="stat-title">{t('dashboard.monthlyMinimum')}</div>
          <div className="stat-value">{formatMoney(minimum)}</div>
        </div>
        <div className="stat">
          <div className="stat-title">{t('dashboard.netWorth')}</div>
          <div className="stat-value text-success">{formatMoney(cash)}</div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <MonthSummaryCard />
        <section className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title">
              <Link to="/debts" className="link-hover">{t('dashboard.debts')}</Link>
            </h2>
            {openDebts.length === 0 && <p className="text-base-content/60">{t('dashboard.noDebts')}</p>}
            {openDebts.map((d) => {
              const paid = d.original_amount_cents - d.current_balance_cents
              const pct = d.original_amount_cents ? Math.round((paid / d.original_amount_cents) * 100) : 0
              return (
                <div key={d.id}>
                  <div className="flex justify-between text-sm">
                    <span>{d.name}</span>
                    <span>{formatMoney(d.current_balance_cents)}</span>
                  </div>
                  <progress className="progress progress-success w-full" value={pct} max={100} />
                </div>
              )
            })}
          </div>
        </section>
        <section className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title">
              <Link to="/accounts" className="link-hover">{t('dashboard.accounts')}</Link>
            </h2>
            {active.length === 0 && <p className="text-base-content/60">{t('dashboard.noAccounts')}</p>}
            {active.map((a) => (
              <div key={a.id} className="flex justify-between">
                <span>{a.name}</span>
                <span>{formatMoney(a.balance_cents)}</span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  )
}
