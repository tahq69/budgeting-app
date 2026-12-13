import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeftRight, Landmark, MoreHorizontal, PiggyBank, Search } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Empty, EmptyDescription, EmptyHeader } from '@/components/ui/empty'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { cn } from '@/lib/utils'
import { api, type Transaction, type TransactionPage } from '../api'
import { CategorySelect } from '../components/CategorySelect'
import { ErrorAlert } from '../components/ErrorAlert'
import { MonthField } from '../components/MonthField'
import { PageHeader } from '../components/PageHeader'
import { formatMoney, formatShortDate } from '../format'
import { currentMonth, useAccounts, useCategories } from '../queries'

const PAGE = 100
type Kind = 'all' | 'spending' | 'income' | 'transfers' | 'savings' | 'debt'
const KINDS: Kind[] = ['all', 'spending', 'income', 'transfers', 'savings', 'debt']

export function Transactions() {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const [params, setParams] = useSearchParams()
  const accounts = useAccounts()
  const pots = accounts.data?.filter((a) => !a.is_archived && (a.type === 'savings' || a.type === 'investment')) ?? []
  const categories = useCategories()
  const [limit, setLimit] = useState(PAGE)

  // No month param = current month (or all months for the uncategorized review); 'all' = no month filter.
  const monthParam = params.get('month') ?? (params.has('uncategorized') ? 'all' : currentMonth())
  const month = monthParam === 'all' ? '' : monthParam
  const filters = {
    month,
    account_id: params.get('account') ?? '',
    category_id: params.get('category') ?? '',
    kind: (params.get('kind') ?? 'all') as Kind,
    uncategorized: params.has('uncategorized'),
    q: params.get('q') ?? '',
  }
  const setMany = (updates: Record<string, string | null>) => {
    const next = new URLSearchParams(params)
    for (const [key, value] of Object.entries(updates)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    if (!('month' in updates) && !next.has('month')) next.set('month', monthParam)
    setParams(next, { replace: true })
    setLimit(PAGE)
  }
  const set = (key: string, value: string | null) => setMany({ [key]: value })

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
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ['transactions'] })
      void qc.invalidateQueries({ queryKey: ['summary'] })
      void qc.invalidateQueries({ queryKey: ['accounts'] })
      void qc.invalidateQueries({ queryKey: ['savings'] })
      void qc.invalidateQueries({ queryKey: ['rules'] })
      if (res.similar_updated > 0) toast.success(t('tx.similarUpdated', { count: res.similar_updated }))
    },
    onError: (e) => toast.error(e.message),
  })

  const setCategory = (tx: Transaction, category_id: number | null) => {
    update.mutate({ id: tx.id, body: { category_id } })
    const label = tx.counterparty || tx.description
    if (category_id && label) {
      toast(t('tx.ruleSuggest', { name: label }), {
        duration: 8000,
        action: {
          label: t('tx.ruleYes'),
          onClick: () => update.mutate({ id: tx.id, body: { category_id, create_rule: true } }),
        },
      })
    }
  }

  const accountName = (id: number) => accounts.data?.find((a) => a.id === id)?.name ?? ''
  const isPot = (id: number | null) => id !== null && pots.some((a) => a.id === id)
  // Where the money of a transfer went (or came from): a savings pot gets its own badge.
  const transferBadge = (tx: Transaction) => {
    const other = tx.other_account_id
    const out = tx.amount_cents < 0
    if (isPot(other) || (isPot(tx.account_id) && other !== null)) {
      const label = isPot(other)
        ? t(out ? 'tx.intoSavings' : 'tx.fromSavings', { name: accountName(other!) })
        : t(out ? 'tx.savingsOut' : 'tx.savingsIn', { name: other ? accountName(other) : '' })
      return (
        <Badge variant="outline" className="max-w-full text-emerald-700 dark:text-emerald-300" title={label}>
          <PiggyBank /><span className="truncate">{label}</span>
        </Badge>
      )
    }
    const label = other ? t(out ? 'tx.transferTo' : 'tx.transferFrom', { name: accountName(other) }) : t('tx.transfer')
    return (
      <Badge variant="outline" className="max-w-full text-sky-700 dark:text-sky-300" title={label}>
        <ArrowLeftRight /><span className="truncate">{label}</span>
      </Badge>
    )
  }
  const data = page.data

  return (
    <div className="space-y-4">
      <PageHeader title={t('nav.transactions')} />

      <div className="grid grid-cols-2 gap-2 lg:flex lg:flex-wrap lg:items-center">
        <MonthField className="col-span-2 sm:col-span-1 lg:w-56" clearable value={filters.month}
          onChange={(m) => set('month', m || 'all')} />
        <div className="lg:w-40">
          <NativeSelect className="w-full" value={filters.account_id} onChange={(e) => set('account', e.target.value)}>
            <NativeSelectOption value="">{t('tx.allAccounts')}</NativeSelectOption>
            {accounts.data?.map((a) => <NativeSelectOption key={a.id} value={a.id}>{a.name}</NativeSelectOption>)}
          </NativeSelect>
        </div>
        <CategorySelect className="lg:w-48" categories={categories.data ?? []}
          value={filters.category_id ? Number(filters.category_id) : null}
          onChange={(id) => setMany({ category: id ? String(id) : null, uncategorized: null })}
          emptyLabel={t('tx.allCategories')}
          uncategorizedOption={{
            selected: filters.uncategorized,
            onSelect: () => setMany({ category: null, uncategorized: '1' }),
          }} />
        <div className="lg:w-44">
          <NativeSelect className="w-full" value={filters.kind} onChange={(e) => set('kind', e.target.value)}>
            {KINDS.map((k) => <NativeSelectOption key={k} value={k}>{t(`tx.filter.${k}`)}</NativeSelectOption>)}
          </NativeSelect>
        </div>
        <InputGroup className="lg:w-56">
          <InputGroupAddon><Search /></InputGroupAddon>
          <InputGroupInput type="search" placeholder={t('tx.search')} defaultValue={filters.q}
            onKeyDown={(e) => e.key === 'Enter' && set('q', (e.target as HTMLInputElement).value)}
            onBlur={(e) => e.target.value !== filters.q && set('q', e.target.value)} />
        </InputGroup>
      </div>

      <ErrorAlert error={page.error} />

      {data && (
        <div className="text-muted-foreground flex flex-wrap gap-x-6 gap-y-1 text-sm">
          <span>{t('tx.count', { count: data.total })}</span>
          <span className="text-positive tabular-nums">+{formatMoney(data.sum_in_cents)}</span>
          <span className="text-negative tabular-nums">{formatMoney(data.sum_out_cents)}</span>
        </div>
      )}

      <Card className="gap-0 divide-y py-0">
        {data?.items.map((tx) => (
          <div key={tx.id}
            className="grid grid-cols-[3.5rem_1fr_auto] items-center gap-x-3 gap-y-1.5 px-4 py-2.5 sm:grid-cols-[4rem_1fr_15rem_7rem]">
            <div className="text-muted-foreground text-xs">{formatShortDate(tx.booked_on)}</div>
            <div className="min-w-0">
              <div className="truncate text-sm font-medium">{tx.counterparty || tx.description}</div>
              <div className="text-muted-foreground flex items-center gap-2 text-xs">
                <Badge variant="secondary" className="shrink-0 px-1.5 py-0 text-[10px]">{accountName(tx.account_id)}</Badge>
                {tx.counterparty && tx.description.replace(/^[^:]+: /, '') !== tx.counterparty && (
                  <span className="truncate">{tx.description}</span>
                )}
              </div>
            </div>
            <div className={cn('text-right text-sm font-medium tabular-nums sm:col-start-4', tx.amount_cents > 0 && 'text-positive')}>
              {formatMoney(tx.amount_cents)}
              {tx.fee_cents > 0 && <div className="text-muted-foreground text-xs">{t('tx.fee')} {formatMoney(tx.fee_cents)}</div>}
            </div>
            <div className="col-span-2 col-start-2 flex items-center gap-1 sm:col-span-1 sm:col-start-3 sm:row-start-1">
              <div className="min-w-0 flex-1">
                {tx.transfer_id ? (
                  transferBadge(tx)
                ) :  tx.hint === 'loan_principal' ? (
                  <Badge variant="outline" className="text-amber-700 dark:text-amber-300">
                    <Landmark />{tx.debt_id ? t('tx.debtPayment') : t('tx.loanUnlinked')}
                  </Badge>
                ) : (
                  <CategorySelect size="sm" highlightEmpty categories={categories.data ?? []}
                    kind={tx.amount_cents < 0 ? 'expense' : 'income'} value={tx.category_id}
                    onChange={(id) => setCategory(tx, id)} />
                )}
              </div>
              {tx.hint === 'mirror' ? (
                <span className="size-8" />
              ) : (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon-sm" aria-label={t('tx.actions')}><MoreHorizontal /></Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {tx.transfer_id ? (
                    <DropdownMenuItem onSelect={() => update.mutate({ id: tx.id, body: { is_transfer: false } })}>
                      {t('tx.notTransfer')}
                    </DropdownMenuItem>
                  ) : (
                    <>
                      <DropdownMenuItem onSelect={() => update.mutate({ id: tx.id, body: { is_transfer: true } })}>
                        {t('tx.markTransfer')}
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => update.mutate({ id: tx.id, body: { is_transfer: true, create_rule: true } })}>
                        {t('tx.markTransferAlways')}
                      </DropdownMenuItem>
                    </>
                  )}
                  {pots.filter((a) => a.id !== tx.account_id).length > 0 && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuSub>
                        <DropdownMenuSubTrigger>{t('tx.toSavings')}</DropdownMenuSubTrigger>
                        <DropdownMenuSubContent>
                          <DropdownMenuLabel className="text-muted-foreground text-xs font-normal">
                            {t('tx.toSavingsHint')}
                          </DropdownMenuLabel>
                          {pots.filter((a) => a.id !== tx.account_id).map((a) => (
                            <DropdownMenuItem key={a.id} onSelect={() => update.mutate({
                              id: tx.id,
                              body: { is_transfer: true, transfer_account_id: a.id, create_rule: true },
                            })}>
                              {a.name}
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuSubContent>
                      </DropdownMenuSub>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
              )}
            </div>
          </div>
        ))}
        {data && data.items.length === 0 && (
          <Empty>
            <EmptyHeader><EmptyDescription>{t('tx.empty')}</EmptyDescription></EmptyHeader>
          </Empty>
        )}
      </Card>

      {data && data.items.length < data.total && (
        <Button variant="outline" size="sm" onClick={() => setLimit(limit + PAGE)}>{t('tx.more')}</Button>
      )}
    </div>
  )
}
