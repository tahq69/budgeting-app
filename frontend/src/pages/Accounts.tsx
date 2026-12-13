import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { api, type Account, type AccountInput, type AccountType, type User } from '../api'
import { ErrorAlert, Field } from '../components/Field'
import { Modal } from '../components/Modal'
import { MoneyInput } from '../components/MoneyInput'
import { formatMoney } from '../format'

const TYPES: AccountType[] = ['checking', 'card', 'savings', 'investment', 'cash', 'loan']

const EMPTY: AccountInput = {
  name: '',
  type: 'checking',
  institution: null,
  identifier: null,
  owner_user_id: null,
  opening_balance_cents: 0,
}

export function Accounts() {
  const { t } = useTranslation()
  const accounts = useQuery({ queryKey: ['accounts'], queryFn: () => api.get<Account[]>('/accounts') })
  const users = useQuery({ queryKey: ['users'], queryFn: () => api.get<User[]>('/users') })
  const [editing, setEditing] = useState<Account | 'new' | null>(null)
  const userName = (id: number | null) =>
    id === null ? t('common.shared') : (users.data?.find((u) => u.id === id)?.display_name ?? '')

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{t('accounts.title')}</h1>
        <button className="btn btn-primary btn-sm" onClick={() => setEditing('new')}>
          <Plus size={16} /> {t('accounts.new')}
        </button>
      </div>
      <ErrorAlert error={accounts.error} />
      <div className="overflow-x-auto">
        <table className="table bg-base-100 shadow">
          <thead>
            <tr>
              <th>{t('accounts.name')}</th>
              <th className="hidden sm:table-cell">{t('accounts.type')}</th>
              <th className="hidden sm:table-cell">{t('accounts.owner')}</th>
              <th className="text-right">{t('accounts.balance')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {accounts.data?.map((a) => (
              <tr key={a.id} className={a.is_archived ? 'opacity-50' : ''}>
                <td>
                  <div className="font-medium">{a.name}</div>
                  <div className="text-base-content/60 text-xs">{a.institution}</div>
                </td>
                <td className="hidden sm:table-cell">{t(`accounts.types.${a.type}`)}</td>
                <td className="hidden sm:table-cell">{userName(a.owner_user_id)}</td>
                <td className="text-right">{formatMoney(a.balance_cents)}</td>
                <td className="text-right">
                  <button className="btn btn-ghost btn-xs" onClick={() => setEditing(a)} aria-label={t('common.edit')}>
                    <Pencil size={14} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Modal
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === 'new' ? t('accounts.new') : t('common.edit')}
      >
        {editing !== null && (
          <AccountForm account={editing === 'new' ? null : editing} users={users.data ?? []}
            onDone={() => setEditing(null)} />
        )}
      </Modal>
    </div>
  )
}

function AccountForm({ account, users, onDone }: { account: Account | null; users: User[]; onDone: () => void }) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const [form, setForm] = useState<AccountInput>(account ?? EMPTY)
  const [archived, setArchived] = useState(account?.is_archived ?? false)
  const save = useMutation({
    mutationFn: () =>
      account
        ? api.patch(`/accounts/${account.id}`, { ...form, is_archived: archived })
        : api.post('/accounts', form),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['accounts'] })
      onDone()
    },
  })
  const remove = useMutation({
    mutationFn: () => api.delete(`/accounts/${account!.id}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['accounts'] })
      onDone()
    },
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    save.mutate()
  }
  return (
    <form onSubmit={submit}>
      <ErrorAlert error={save.error ?? remove.error} />
      <Field label={t('accounts.name')}>
        <input className="input w-full" required value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })} />
      </Field>
      <Field label={t('accounts.type')}>
        <select className="select w-full" value={form.type}
          onChange={(e) => setForm({ ...form, type: e.target.value as AccountType })}>
          {TYPES.map((ty) => <option key={ty} value={ty}>{t(`accounts.types.${ty}`)}</option>)}
        </select>
      </Field>
      <div className="grid gap-x-3 sm:grid-cols-2">
        <Field label={t('accounts.institution')}>
          <input className="input w-full" value={form.institution ?? ''}
            onChange={(e) => setForm({ ...form, institution: e.target.value || null })} />
        </Field>
        <Field label={t('accounts.identifier')}>
          <input className="input w-full" value={form.identifier ?? ''}
            onChange={(e) => setForm({ ...form, identifier: e.target.value || null })} />
        </Field>
        <Field label={t('accounts.owner')}>
          <select className="select w-full" value={form.owner_user_id ?? ''}
            onChange={(e) => setForm({ ...form, owner_user_id: e.target.value ? Number(e.target.value) : null })}>
            <option value="">{t('common.shared')}</option>
            {users.map((u) => <option key={u.id} value={u.id}>{u.display_name}</option>)}
          </select>
        </Field>
        <Field label={t('accounts.openingBalance')}>
          <MoneyInput value={form.opening_balance_cents}
            onChange={(c) => setForm({ ...form, opening_balance_cents: c ?? 0 })} />
        </Field>
      </div>
      {account && (
        <label className="label mt-3">
          <input type="checkbox" className="toggle toggle-sm" checked={archived}
            onChange={(e) => setArchived(e.target.checked)} />
          {t('accounts.archived')}
        </label>
      )}
      <div className="modal-action">
        {account && (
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
