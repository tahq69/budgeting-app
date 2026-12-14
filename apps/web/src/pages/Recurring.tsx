import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, Clock, EyeOff, MoreHorizontal, Pencil, Receipt, Eye } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { api, type RecurringItem, type RecurringReport } from '../api'
import { ErrorAlert } from '../components/ErrorAlert'
import { MonthField } from '../components/MonthField'
import { PageHeader } from '../components/PageHeader'
import { formatMoney, formatShortDate } from '../format'
import { categoryLabel, currentMonth, useAccounts, useCategories } from '../queries'

const ORDER = { overdue: 0, due: 1, paid: 2, none: 3 } as const

/** Text to find this payment's rows in Operations. */
function searchText(item: RecurringItem): string {
  if (item.key.startsWith('loan:')) return item.key.slice(5)
  const [party, text] = item.key.split('|')
  return (party || text).slice(0, 40)
}

export function Recurring() {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const month = params.get('month') ?? currentMonth()
  const report = useQuery({
    queryKey: ['recurring', month],
    queryFn: () => api.get<RecurringReport>(`/recurring?month=${month}`),
  })
  const [renaming, setRenaming] = useState<RecurringItem | null>(null)
  const items = report.data?.items ?? []
  const visible = items.filter((i) => !i.hidden && (i.active || i.month.paid_cents > 0))
  const thisMonth = visible
    .filter((i) => i.month.status !== 'none')
    .sort((a, b) => ORDER[a.month.status] - ORDER[b.month.status]
      || (a.month.next_on ?? a.month.paid_on[0] ?? '').localeCompare(b.month.next_on ?? b.month.paid_on[0] ?? ''))
  const otherMonths = visible.filter((i) => i.month.status === 'none')
  const ended = items.filter((i) => !i.hidden && !i.active && i.month.paid_cents === 0)
  const hidden = items.filter((i) => i.hidden)
  const r = report.data

  return (
    <div className="space-y-6">
      <PageHeader title={t('recurring.title')} description={t('recurring.description')}>
        <MonthField value={month} onChange={(m) => setParams(m === currentMonth() ? {} : { month: m })} />
      </PageHeader>
      <ErrorAlert error={report.error} />

      {r && items.length === 0 && (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>{t('recurring.emptyTitle')}</EmptyTitle>
            <EmptyDescription>{t('recurring.empty')}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}

      {r && items.length > 0 && (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <Stat label={t('recurring.expected')} value={formatMoney(r.expected_cents)} />
            <Stat label={t('recurring.paid')} value={formatMoney(r.paid_cents)} className="text-positive" />
            <Stat label={t('recurring.remaining')} value={formatMoney(r.remaining_cents)}
              className={r.remaining_cents > 0 ? 'text-negative' : undefined} />
          </div>

          <Card>
            <CardHeader>
              <CardTitle>{t('recurring.thisMonth')}</CardTitle>
              <CardDescription>{t('recurring.thisMonthHint')}</CardDescription>
            </CardHeader>
            <CardContent className="divide-y p-0">
              {thisMonth.length === 0 && <p className="text-muted-foreground px-6 py-4 text-sm">{t('recurring.nothing')}</p>}
              {thisMonth.map((i) => <Row key={i.key} item={i} onRename={() => setRenaming(i)} />)}
            </CardContent>
          </Card>

          {otherMonths.length > 0 && (
            <Section title={t('recurring.otherMonths')} hint={t('recurring.otherMonthsHint')} items={otherMonths} onRename={setRenaming} open />
          )}
          {ended.length > 0 && (
            <Section title={t('recurring.ended')} hint={t('recurring.endedHint')} items={ended} onRename={setRenaming} />
          )}
          {hidden.length > 0 && (
            <Section title={t('recurring.hidden')} hint={t('recurring.hiddenHint')} items={hidden} onRename={setRenaming} />
          )}
        </>
      )}
      {renaming && <RenameDialog item={renaming} onClose={() => setRenaming(null)} />}
    </div>
  )
}

function Section({ title, hint, items, onRename, open }: {
  title: string; hint: string; items: RecurringItem[]; onRename: (i: RecurringItem) => void; open?: boolean
}) {
  return (
    <Collapsible defaultOpen={open}>
      <Card>
        <CardHeader>
          <CollapsibleTrigger asChild>
            <button type="button" className="text-left">
              <CardTitle className="hover:underline">{title} · {items.length}</CardTitle>
            </button>
          </CollapsibleTrigger>
          <CardDescription>{hint}</CardDescription>
        </CardHeader>
        <CollapsibleContent>
          <CardContent className="divide-y p-0">
            {items.map((i) => <Row key={i.key} item={i} onRename={() => onRename(i)} />)}
          </CardContent>
        </CollapsibleContent>
      </Card>
    </Collapsible>
  )
}

function useOverride() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: { key: string; name?: string | null; hidden?: boolean }) => api.put('/recurring/override', body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['recurring'] })
      void qc.invalidateQueries({ queryKey: ['forecast'] })
    },
  })
}

function Row({ item, onRename }: { item: RecurringItem; onRename: () => void }) {
  const { t } = useTranslation()
  const accounts = useAccounts()
  const categories = useCategories()
  const override = useOverride()
  const m = item.month
  const account = accounts.data?.find((a) => a.id === item.account_id)?.name
  const category = item.kind === 'bill' ? categoryLabel(categories.data, item.category_id) : t(`recurring.kinds.${item.kind}`)
  const when = item.cadence === 'monthly' && item.day_of_month
    ? t('recurring.everyMonth', { day: item.day_of_month })
    : t(`recurring.cadence.${item.cadence}`)
  const amount = m.status === 'paid' ? m.paid_cents : m.remaining_cents || item.amount_cents
  return (
    <div className="flex items-center gap-3 px-4 py-3 sm:px-6">
      <StatusIcon status={m.status} />
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium">{item.name}</div>
        <div className="text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          <span>{when}</span>
          {category && <span className="hidden sm:inline">· {category}</span>}
          {account && <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">{account}</Badge>}
        </div>
      </div>
      <div className="text-right">
        <div className="font-medium tabular-nums">
          {item.amount_varies && m.status !== 'paid' ? '≈ ' : ''}{formatMoney(amount)}
        </div>
        <StatusText item={item} />
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={t('tx.actions')}><MoreHorizontal /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem asChild>
            <Link to={`/transactions?month=all&q=${encodeURIComponent(searchText(item))}`}><Receipt /> {t('recurring.showTransactions')}</Link>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={onRename}><Pencil /> {t('recurring.rename')}</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => override.mutate({ key: item.key, hidden: !item.hidden })}>
            {item.hidden ? <><Eye /> {t('recurring.unhide')}</> : <><EyeOff /> {t('recurring.hide')}</>}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

function StatusIcon({ status }: { status: RecurringItem['month']['status'] }) {
  if (status === 'paid') return <CheckCircle2 className="text-positive size-5 shrink-0" aria-hidden />
  if (status === 'overdue') return <AlertTriangle className="size-5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
  return <Clock className={cn('size-5 shrink-0', status === 'due' ? 'text-sky-600 dark:text-sky-400' : 'text-muted-foreground')} aria-hidden />
}

function StatusText({ item }: { item: RecurringItem }) {
  const { t } = useTranslation()
  const m = item.month
  if (m.status === 'paid') {
    return <div className="text-positive text-xs">{t('recurring.status.paid', { date: formatShortDate(m.paid_on[m.paid_on.length - 1]) })}</div>
  }
  if (m.status === 'overdue') {
    return <div className="text-xs text-amber-700 dark:text-amber-300">{t('recurring.status.overdue', { date: formatShortDate(m.next_on!) })}</div>
  }
  if (m.status === 'due') {
    return <div className="text-muted-foreground text-xs">{t('recurring.status.due', { date: formatShortDate(m.next_on!) })}</div>
  }
  return (
    <div className="text-muted-foreground text-xs">
      {item.active && item.next_due
        ? t('recurring.status.next', { date: formatShortDate(item.next_due) })
        : t('recurring.status.last', { date: formatShortDate(item.last_paid_on) })}
    </div>
  )
}

function RenameDialog({ item, onClose }: { item: RecurringItem; onClose: () => void }) {
  const { t } = useTranslation()
  const override = useOverride()
  const [name, setName] = useState(item.name === item.detected_name ? '' : item.name)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    override.mutate({ key: item.key, name: name.trim() || null }, { onSuccess: onClose })
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>{t('recurring.rename')}</DialogTitle></DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <ErrorAlert error={override.error} />
          <Field>
            <FieldLabel htmlFor="rec-name">{t('recurring.name')}</FieldLabel>
            <Input id="rec-name" autoFocus maxLength={100} value={name} placeholder={item.detected_name}
              onChange={(e) => setName(e.target.value)} />
            <FieldDescription>{t('recurring.nameHint', { name: item.detected_name })}</FieldDescription>
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
            <Button type="submit" disabled={override.isPending}>{t('common.save')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function Stat({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <Card className="gap-1 py-4">
      <CardHeader className="px-4">
        <CardDescription>{label}</CardDescription>
        <CardTitle className={cn('text-2xl tabular-nums', className)}>{value}</CardTitle>
      </CardHeader>
    </Card>
  )
}
