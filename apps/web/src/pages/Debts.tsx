import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarClock, Pencil, Plus } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Progress } from '@/components/ui/progress'
import { Switch } from '@/components/ui/switch'
import { api, type Debt, type DebtInput, type DebtKind } from '../api'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { DebtScheduleDialog } from '../components/DebtScheduleDialog'
import { ErrorAlert } from '../components/ErrorAlert'
import { MoneyInput } from '../components/MoneyInput'
import { PageHeader } from '../components/PageHeader'
import { PayoffPlan } from '../components/PayoffPlan'
import { formatDate, formatMoney, formatMonth } from '../format'

const KINDS: DebtKind[] = ['loan', 'mortgage', 'credit_card', 'leasing', 'personal', 'other']

const today = () => new Date().toISOString().slice(0, 10)

const EMPTY: DebtInput = {
  name: '',
  kind: 'loan',
  lender: null,
  reference: null,
  original_amount_cents: 0,
  current_balance_cents: 0,
  balance_as_of: today(),
  annual_rate_pct: 0,
  minimum_payment_cents: 0,
  payment_day: null,
}

export function Debts() {
  const { t } = useTranslation()
  const debts = useQuery({ queryKey: ['debts'], queryFn: () => api.get<Debt[]>('/debts') })
  const [editing, setEditing] = useState<Debt | 'new' | null>(null)
  const [scheduleFor, setScheduleFor] = useState<Debt | null>(null)

  return (
    <div className="space-y-6">
      <PageHeader title={t('debts.title')}>
        <Button size="sm" onClick={() => setEditing('new')}><Plus /> {t('debts.new')}</Button>
      </PageHeader>
      <ErrorAlert error={debts.error} />
      {debts.data?.length === 0 && (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>{t('debts.title')}</EmptyTitle>
            <EmptyDescription>{t('dashboard.noDebts')}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {debts.data?.map((d) => {
          const balance = d.estimated_balance_cents ?? d.current_balance_cents
          const paid = d.original_amount_cents - balance
          const pct = d.original_amount_cents ? Math.round((paid / d.original_amount_cents) * 100) : 0
          return (
            <Card key={d.id} className={d.is_closed ? 'opacity-60' : ''}>
              <CardHeader>
                <CardTitle>{d.name}</CardTitle>
                <CardDescription>
                  {t(`debts.kinds.${d.kind}`)}{d.lender ? ` · ${d.lender}` : ''}
                  {d.is_closed && <Badge variant="outline" className="ml-2">{t('debts.closed')}</Badge>}
                </CardDescription>
                <CardAction className="flex gap-1">
                  <Button variant="ghost" size="icon-sm" onClick={() => setScheduleFor(d)}
                    aria-label={t('debts.schedule.button')} title={t('debts.schedule.button')}>
                    <CalendarClock />
                  </Button>
                  <Button variant="ghost" size="icon-sm" onClick={() => setEditing(d)} aria-label={t('common.edit')}>
                    <Pencil />
                  </Button>
                </CardAction>
              </CardHeader>
              <CardContent className="space-y-2">
                <div className="text-negative text-2xl font-semibold tabular-nums">{formatMoney(balance)}</div>
                <div className="text-muted-foreground text-xs">
                  {balance === d.current_balance_cents
                    ? `${t('debts.balanceAsOf')}: ${formatDate(d.balance_as_of)}`
                    : t('debts.estimatedHint', {
                        date: formatDate(d.balance_as_of),
                        amount: formatMoney(d.current_balance_cents),
                        paid: formatMoney(d.current_balance_cents - balance),
                      })}
                </div>
                {d.schedule_end && (
                  <button type="button" className="text-muted-foreground block text-xs hover:underline" onClick={() => setScheduleFor(d)}>
                    {t('debts.schedule.until', { end: formatMonth(d.schedule_end.slice(0, 7)) })}
                  </button>
                )}
                <Progress value={pct} className="[&>[data-slot=progress-indicator]]:bg-positive" />
              </CardContent>
              <CardFooter className="text-muted-foreground justify-between text-sm">
                <span>{t('debts.paid')}: {pct}%</span>
                <span>{Number(d.annual_rate_pct)}% · {formatMoney(d.minimum_payment_cents)}{t('debts.perMonth')}</span>
              </CardFooter>
            </Card>
          )
        })}
      </div>
      <PayoffPlan />
      {scheduleFor && <DebtScheduleDialog debt={scheduleFor} onClose={() => setScheduleFor(null)} />}
      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{editing === 'new' ? t('debts.new') : t('common.edit')}</DialogTitle>
          </DialogHeader>
          {editing !== null && <DebtForm debt={editing === 'new' ? null : editing} onDone={() => setEditing(null)} />}
        </DialogContent>
      </Dialog>
    </div>
  )
}

function DebtForm({ debt, onDone }: { debt: Debt | null; onDone: () => void }) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const [form, setForm] = useState<DebtInput>(debt ? { ...debt, annual_rate_pct: Number(debt.annual_rate_pct) } : EMPTY)
  const [closed, setClosed] = useState(debt?.is_closed ?? false)
  const done = () => {
    void qc.invalidateQueries({ queryKey: ['debts'] }) // also the payoff plan
    void qc.invalidateQueries({ queryKey: ['transactions'] })
    onDone()
  }
  const save = useMutation({
    mutationFn: () => (debt ? api.patch(`/debts/${debt.id}`, { ...form, is_closed: closed }) : api.post('/debts', form)),
    onSuccess: done,
  })
  const remove = useMutation({ mutationFn: () => api.delete(`/debts/${debt!.id}`), onSuccess: done })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    save.mutate()
  }
  return (
    <form onSubmit={submit}>
      <FieldGroup>
        <ErrorAlert error={save.error ?? remove.error} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="d-name">{t('debts.name')}</FieldLabel>
            <Input id="d-name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Field>
            <FieldLabel htmlFor="d-kind">{t('debts.kind')}</FieldLabel>
            <NativeSelect id="d-kind" className="w-full" value={form.kind}
              onChange={(e) => setForm({ ...form, kind: e.target.value as DebtKind })}>
              {KINDS.map((k) => <NativeSelectOption key={k} value={k}>{t(`debts.kinds.${k}`)}</NativeSelectOption>)}
            </NativeSelect>
          </Field>
          <Field>
            <FieldLabel htmlFor="d-lender">{t('debts.lender')}</FieldLabel>
            <Input id="d-lender" value={form.lender ?? ''} onChange={(e) => setForm({ ...form, lender: e.target.value || null })} />
          </Field>
          <Field>
            <FieldLabel htmlFor="d-ref">{t('debts.reference')}</FieldLabel>
            <Input id="d-ref" value={form.reference ?? ''} onChange={(e) => setForm({ ...form, reference: e.target.value || null })} />
            <FieldDescription>{t('debts.referenceHint')}</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="d-orig">{t('debts.originalAmount')}</FieldLabel>
            <MoneyInput id="d-orig" required value={form.original_amount_cents}
              onChange={(c) => setForm({ ...form, original_amount_cents: c ?? 0 })} />
          </Field>
          <Field>
            <FieldLabel htmlFor="d-cur">{t('debts.currentBalance')}</FieldLabel>
            <MoneyInput id="d-cur" required value={form.current_balance_cents}
              onChange={(c) => setForm({ ...form, current_balance_cents: c ?? 0 })} />
          </Field>
          <Field>
            <FieldLabel htmlFor="d-asof">{t('debts.balanceAsOf')}</FieldLabel>
            <Input id="d-asof" type="date" required value={form.balance_as_of}
              onChange={(e) => setForm({ ...form, balance_as_of: e.target.value })} />
          </Field>
          <Field>
            <FieldLabel htmlFor="d-rate">{t('debts.rate')}</FieldLabel>
            <Input id="d-rate" type="number" step="0.001" min="0" max="100" value={form.annual_rate_pct}
              onChange={(e) => setForm({ ...form, annual_rate_pct: Number(e.target.value) })} />
          </Field>
          <Field>
            <FieldLabel htmlFor="d-min">{t('debts.minimumPayment')}</FieldLabel>
            <MoneyInput id="d-min" value={form.minimum_payment_cents}
              onChange={(c) => setForm({ ...form, minimum_payment_cents: c ?? 0 })} />
          </Field>
          <Field>
            <FieldLabel htmlFor="d-day">{t('debts.paymentDay')}</FieldLabel>
            <Input id="d-day" type="number" min="1" max="31" value={form.payment_day ?? ''}
              onChange={(e) => setForm({ ...form, payment_day: e.target.value ? Number(e.target.value) : null })} />
          </Field>
        </div>
        {debt && (
          <Field orientation="horizontal">
            <Switch id="d-closed" checked={closed} onCheckedChange={setClosed} />
            <FieldLabel htmlFor="d-closed">{t('debts.closed')}</FieldLabel>
          </Field>
        )}
      </FieldGroup>
      <DialogFooter className="mt-6">
        {debt && (
          <ConfirmDialog
            trigger={<Button type="button" variant="ghost" className="text-destructive sm:mr-auto">{t('common.delete')}</Button>}
            title={t('debts.deleteTitle', { name: debt.name })}
            description={t('debts.deleteHint')}
            onConfirm={() => remove.mutate()} />
        )}
        <Button type="button" variant="outline" onClick={onDone}>{t('common.cancel')}</Button>
        <Button type="submit" disabled={save.isPending}>{t('common.save')}</Button>
      </DialogFooter>
    </form>
  )
}
