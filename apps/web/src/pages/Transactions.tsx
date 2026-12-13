import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeftRight, Landmark, MoreVertical, Search } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { api, type Transaction, type TransactionPage } from '../api'
import { CategorySelect } from '../components/CategorySelect'
import { ErrorAlert } from '../components/Field'
import { formatMoney, formatShortDate } from '../format'
import { currentMonth, useAccounts, useCategories } from '../queries'

const PAGE = 100
type Kind = 'all' | 'spending' | 'income' | 'transfers' | 'debt'

interface Undoable {
  tx: Transaction
  label: string
}

export function Transactions() {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const [params, setParams] = useSearchParams()
  const accounts = useAccounts()
  const categories = useCategories()
  const [limit, setLimit] = useState(PAGE)
  const [suggest, setSuggest] = useState<Undoable | null>(null)

  const month = params.get('month') ?? (params.has('uncategorized') ? '' : currentMonth())
  const filters = {
    month,
    account_id: params.get('account') ?? '',
    category_id: params.get('category') ?? '',
    kind: (params.get('kind') ?? 'all') as Kind,
    uncategorized: params.has('uncategorized'),
    q: params.get('q') ?? '',
  }
  const set = (key: string, value: string | null) => {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    if (key !== 'month' && !next.has('month')) next.set('month', month)
    setParams(next, { replace: true })
    setLimit(PAGE)
  }

  const query = new URLSearchParams({ limit: String(limit), kind: filters.kind })
  if (filters.month) query.set('month', filters.month)
  if (filters.account_id) query.set('account_id', filters.account_id)
  if (filters.category_id) query.set('category_id', filters.category_id)
  if (filters.uncategorized) query.set('uncategorized', 'true')
  if (filters.q) query.set('q', filters.q)

  const page = useQuery({
    queryKey: ['transactions', query.toString()],
    queryFn: () => api.get<TransactionPage>(`/transactions?${query}`),
    placeholderData: keepPreviousData,
  })

  const update = useMutation({
    mutationFn: ({ id, body }: { id: number; body: Record<string, unknown> }) =>
      api.patch<{ transaction: Transaction; similar_updated: number }>(`/transactions/${id}`, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['transactions'] })
      void qc.invalidateQueries({ queryKey: ['summary'] })
    },
  })

  const setCategory = (tx: Transaction, category_id: number | null) => {
    update.mutate({ id: tx.id, body: { category_id } })
    const label = tx.counterparty || tx.description
    if (category_id && label) setSuggest({ tx: { ...tx, category_id }, label })
  }

  const accountName = (id: number) => accounts.data?.find((a) => a.id === id)?.name ?? ''
  const data = page.data

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{t('nav.transactions')}</h1>

      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-end">
        <input type="month" className="input input-sm w-full sm:w-40" value={filters.month}
          onChange={(e) => set('month', e.target.value)} aria-label={t('tx.month')} />
        <select className="select select-sm w-full sm:w-40" value={filters.account_id}
          onChange={(e) => set('account', e.target.value)}>
          <option value="">{t('tx.allAccounts')}</option>
          {accounts.data?.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <CategorySelect className="select select-sm w-full sm:w-48" categories={categories.data ?? []}
          value={filters.category_id ? Number(filters.category_id) : null}
          onChange={(id) => set('category', id ? String(id) : null)} emptyLabel={t('tx.allCategories')} />
        <select className="select select-sm w-full sm:w-40" value={filters.kind} onChange={(e) => set('kind', e.target.value)}>
          {(['all', 'spending', 'income', 'transfers', 'debt'] as Kind[]).map((k) => (
            <option key={k} value={k}>{t(`tx.filter.${k}`)}</option>
          ))}
        </select>
        <label className="input input-sm w-full sm:w-48">
          <Search size={14} className="opacity-50" />
          <input type="search" placeholder={t('tx.search')} defaultValue={filters.q}
            onKeyDown={(e) => e.key === 'Enter' && set('q', (e.target as HTMLInputElement).value)}
            onBlur={(e) => e.target.value !== filters.q && set('q', e.target.value)} />
        </label>
        <label className="label text-sm">
          <input type="checkbox" className="checkbox checkbox-sm" checked={filters.uncategorized}
            onChange={(e) => set('uncategorized', e.target.checked ? '1' : null)} />
          {t('tx.onlyUncategorized')}
        </label>
      </div>

      <ErrorAlert error={page.error ?? update.error} />

      {data && (
        <div className="text-base-content/70 flex flex-wrap gap-x-6 gap-y-1 text-sm">
          <span>{t('tx.count', { count: data.total })}</span>
          <span className="text-success">+{formatMoney(data.sum_in_cents)}</span>
          <span className="text-error">{formatMoney(data.sum_out_cents)}</span>
        </div>
      )}

      <ul className="bg-base-100 rounded-box divide-base-200 divide-y shadow">
        {data?.items.map((tx) => (
          <li key={tx.id} className="grid grid-cols-[3.5rem_1fr_auto] items-center gap-x-3 gap-y-1 px-3 py-2 sm:grid-cols-[4rem_1fr_14rem_7rem_auto]">
            <div className="text-base-content/60 text-xs">{formatShortDate(tx.booked_on)}</div>
            <div className="min-w-0">
              <div className="truncate font-medium">{tx.counterparty || tx.description}</div>
              <div className="text-base-content/60 flex items-center gap-2 text-xs">
                <span className="badge badge-ghost badge-xs shrink-0">{accountName(tx.account_id)}</span>
                {tx.counterparty && tx.description.replace(/^[^:]+: /, '') !== tx.counterparty && (
                  <span className="truncate">{tx.description}</span>
                )}
              </div>
            </div>
            <div className={`text-right font-medium sm:order-last sm:col-start-4 ${tx.amount_cents > 0 ? 'text-success' : ''}`}>
              {formatMoney(tx.amount_cents)}
              {tx.fee_cents > 0 && <div className="text-base-content/50 text-xs">{t('tx.fee')} {formatMoney(tx.fee_cents)}</div>}
            </div>
            <div className="col-span-2 col-start-2 flex items-center gap-1 sm:col-span-1 sm:col-start-3 sm:row-start-1">
              <div className="min-w-0 flex-1">
              {tx.transfer_id ? (
                <span className="badge badge-info badge-soft gap-1 whitespace-nowrap"><ArrowLeftRight size={12} />{t('tx.transfer')}</span>
              ) : tx.hint === 'loan_principal' ? (
                <span className="badge badge-warning badge-soft gap-1 whitespace-nowrap"><Landmark size={12} />
                  {tx.debt_id ? t('tx.debtPayment') : t('tx.loanUnlinked')}</span>
              ) : (
                <CategorySelect
                  className={`select select-xs w-full ${tx.category_id ? '' : 'select-warning'}`}
                  categories={categories.data ?? []}
                  kind={tx.amount_cents < 0 ? 'expense' : 'income'}
                  value={tx.category_id}
                  onChange={(id) => setCategory(tx, id)}
                />
              )}
              </div>
            <div className="dropdown dropdown-end">
              <button tabIndex={0} className="btn btn-ghost btn-xs" aria-label="menu"><MoreVertical size={14} /></button>
              <ul tabIndex={0} className="dropdown-content menu bg-base-100 rounded-box z-10 w-72 p-2 shadow">
                {tx.transfer_id ? (
                  <li><button onClick={() => update.mutate({ id: tx.id, body: { is_transfer: false } })}>{t('tx.notTransfer')}</button></li>
                ) : (
                  <>
                    <li><button onClick={() => update.mutate({ id: tx.id, body: { is_transfer: true } })}>{t('tx.markTransfer')}</button></li>
                    <li><button onClick={() => update.mutate({ id: tx.id, body: { is_transfer: true, create_rule: true } })}>{t('tx.markTransferAlways')}</button></li>
                  </>
                )}
              </ul>
            </div>
            </div>
          </li>
        ))}
        {data && data.items.length === 0 && <li className="text-base-content/60 p-6 text-center">{t('tx.empty')}</li>}
      </ul>

      {data && data.items.length < data.total && (
        <button className="btn btn-sm" onClick={() => setLimit(limit + PAGE)}>{t('tx.more')}</button>
      )}

      {suggest && (
        <div className="toast toast-end z-20">
          <div className="alert bg-base-100 shadow-lg">
            <span className="max-w-64 text-sm">{t('tx.ruleSuggest', { name: suggest.label })}</span>
            <div className="flex gap-1">
              <button className="btn btn-primary btn-xs" onClick={() => {
                update.mutate({ id: suggest.tx.id, body: { category_id: suggest.tx.category_id, create_rule: true } })
                setSuggest(null)
              }}>{t('tx.ruleYes')}</button>
              <button className="btn btn-ghost btn-xs" onClick={() => setSuggest(null)}>{t('common.cancel')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
