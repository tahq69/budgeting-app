import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { api, type Debt, type DebtInput, type DebtKind } from '../api'
import { ErrorAlert, Field } from '../components/Field'
import { Modal } from '../components/Modal'
import { MoneyInput } from '../components/MoneyInput'
import { formatDate, formatMoney } from '../format'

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

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{t('debts.title')}</h1>
        <button className="btn btn-primary btn-sm" onClick={() => setEditing('new')}>
          <Plus size={16} /> {t('debts.new')}
        </button>
      </div>
      <ErrorAlert error={debts.error} />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {debts.data?.map((d) => {
          const paid = d.original_amount_cents - d.current_balance_cents
          const pct = d.original_amount_cents ? Math.round((paid / d.original_amount_cents) * 100) : 0
          return (
            <div key={d.id} className={`card bg-base-100 shadow ${d.is_closed ? 'opacity-50' : ''}`}>
              <div className="card-body gap-1">
                <div className="flex items-start justify-between">
                  <div>
                    <h2 className="card-title">{d.name}</h2>
                    <div className="text-base-content/60 text-sm">
                      {t(`debts.kinds.${d.kind}`)}{d.lender ? ` · ${d.lender}` : ''}
                    </div>
                  </div>
                  <button className="btn btn-ghost btn-xs" onClick={() => setEditing(d)} aria-label={t('common.edit')}>
                    <Pencil size={14} />
                  </button>
                </div>
                <div className="text-error text-2xl font-bold">{formatMoney(d.current_balance_cents)}</div>
                <div className="text-base-content/60 text-xs">
                  {t('debts.balanceAsOf')}: {formatDate(d.balance_as_of)}
                </div>
                <progress className="progress progress-success mt-2 w-full" value={pct} max={100} />
                <div className="flex justify-between text-sm">
                  <span>{t('debts.paid')}: {pct}%</span>
                  <span>{Number(d.annual_rate_pct)}% · {formatMoney(d.minimum_payment_cents)}/мес</span>
                </div>
              </div>
            </div>
          )
        })}
      </div>
      <Modal open={editing !== null} onClose={() => setEditing(null)}
        title={editing === 'new' ? t('debts.new') : t('common.edit')}>
        {editing !== null && (
          <DebtForm debt={editing === 'new' ? null : editing} onDone={() => setEditing(null)} />
        )}
      </Modal>
    </div>
  )
}

function DebtForm({ debt, onDone }: { debt: Debt | null; onDone: () => void }) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const [form, setForm] = useState<DebtInput>(
    debt ? { ...debt, annual_rate_pct: Number(debt.annual_rate_pct) } : EMPTY,
  )
  const [closed, setClosed] = useState(debt?.is_closed ?? false)
  const done = () => {
    void qc.invalidateQueries({ queryKey: ['debts'] })
    onDone()
  }
  const save = useMutation({
    mutationFn: () =>
      debt ? api.patch(`/debts/${debt.id}`, { ...form, is_closed: closed }) : api.post('/debts', form),
    onSuccess: done,
  })
  const remove = useMutation({ mutationFn: () => api.delete(`/debts/${debt!.id}`), onSuccess: done })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    save.mutate()
  }
  return (
    <form onSubmit={submit}>
      <ErrorAlert error={save.error ?? remove.error} />
      <div className="grid gap-x-3 sm:grid-cols-2">
        <Field label={t('debts.name')}>
          <input className="input w-full" required value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </Field>
        <Field label={t('debts.kind')}>
          <select className="select w-full" value={form.kind}
            onChange={(e) => setForm({ ...form, kind: e.target.value as DebtKind })}>
            {KINDS.map((k) => <option key={k} value={k}>{t(`debts.kinds.${k}`)}</option>)}
          </select>
        </Field>
        <Field label={t('debts.lender')}>
          <input className="input w-full" value={form.lender ?? ''}
            onChange={(e) => setForm({ ...form, lender: e.target.value || null })} />
        </Field>
        <Field label={t('debts.reference')} hint={t('debts.referenceHint')}>
          <input className="input w-full" value={form.reference ?? ''}
            onChange={(e) => setForm({ ...form, reference: e.target.value || null })} />
        </Field>
        <Field label={t('debts.originalAmount')}>
          <MoneyInput required value={form.original_amount_cents}
            onChange={(c) => setForm({ ...form, original_amount_cents: c ?? 0 })} />
        </Field>
        <Field label={t('debts.currentBalance')}>
          <MoneyInput required value={form.current_balance_cents}
            onChange={(c) => setForm({ ...form, current_balance_cents: c ?? 0 })} />
        </Field>
        <Field label={t('debts.balanceAsOf')}>
          <input type="date" className="input w-full" required value={form.balance_as_of}
            onChange={(e) => setForm({ ...form, balance_as_of: e.target.value })} />
        </Field>
        <Field label={t('debts.rate')}>
          <input type="number" step="0.001" min="0" max="100" className="input w-full"
            value={form.annual_rate_pct}
            onChange={(e) => setForm({ ...form, annual_rate_pct: Number(e.target.value) })} />
        </Field>
        <Field label={t('debts.minimumPayment')}>
          <MoneyInput value={form.minimum_payment_cents}
            onChange={(c) => setForm({ ...form, minimum_payment_cents: c ?? 0 })} />
        </Field>
        <Field label={t('debts.paymentDay')}>
          <input type="number" min="1" max="31" className="input w-full" value={form.payment_day ?? ''}
            onChange={(e) => setForm({ ...form, payment_day: e.target.value ? Number(e.target.value) : null })} />
        </Field>
      </div>
      {debt && (
        <label className="label mt-3">
          <input type="checkbox" className="toggle toggle-sm" checked={closed}
            onChange={(e) => setClosed(e.target.checked)} />
          {t('debts.closed')}
        </label>
      )}
      <div className="modal-action">
        {debt && (
          <button type="button" className="btn btn-ghost text-error mr-auto" onClick={() => remove.mutate()}>
            {t('common.delete')}
          </button>
        )}
        <button type="button" className="btn" onClick={onDone}>{t('common.cancel')}</button>
        <button className="btn btn-primary" disabled={save.isPending}>{t('common.save')}</button>
      </div>
    </form>
  )
}
