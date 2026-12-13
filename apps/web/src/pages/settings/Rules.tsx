import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { api, type Rule, type RuleAction } from '../../api'
import { CategorySelect } from '../../components/CategorySelect'
import { ErrorAlert, Field } from '../../components/Field'
import { categoryLabel, useCategories } from '../../queries'
import { SettingsPage } from './SettingsPage'

export function RulesSettings() {
  return (
    <SettingsPage section="rules">
      <Rules />
    </SettingsPage>
  )
}

function Rules() {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const categories = useCategories()
  const rules = useQuery({ queryKey: ['rules'], queryFn: () => api.get<Rule[]>('/rules') })
  const [showDefaults, setShowDefaults] = useState(false)
  const [form, setForm] = useState<{ pattern: string; action: RuleAction; category_id: number | null }>({
    pattern: '', action: 'category', category_id: null,
  })
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['rules'] })
    void qc.invalidateQueries({ queryKey: ['transactions'] })
    void qc.invalidateQueries({ queryKey: ['summary'] })
  }
  const create = useMutation({
    mutationFn: () => api.post('/rules', form),
    onSuccess: () => {
      setForm({ pattern: '', action: 'category', category_id: null })
      refresh()
    },
  })
  const remove = useMutation({ mutationFn: (id: number) => api.delete(`/rules/${id}`), onSuccess: refresh })
  const apply = useMutation({
    mutationFn: () => api.post<{ categorized: number; transfers: number }>('/rules/apply'),
    onSuccess: refresh,
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    create.mutate()
  }

  const mine = rules.data?.filter((r) => !r.is_default) ?? []
  const defaults = rules.data?.filter((r) => r.is_default) ?? []
  const target = (r: Rule) =>
    r.action === 'transfer' ? t('rules.asTransfer') : categoryLabel(categories.data, r.category_id)

  const table = (list: Rule[]) => (
    <table className="table table-sm">
      <tbody>
        {list.map((r) => (
          <tr key={r.id}>
            <td><code>{r.pattern}</code>{r.match_type === 'equals' && <span className="badge badge-ghost badge-xs ml-1">=</span>}</td>
            <td>{target(r)}</td>
            <td className="text-right">
              <button className="btn btn-ghost btn-xs" onClick={() => remove.mutate(r.id)} aria-label={t('common.delete')}>
                <Trash2 size={14} />
              </button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )

  return (
    <section className="card bg-base-100 shadow">
      <div className="card-body">
        <ErrorAlert error={create.error ?? remove.error ?? apply.error} />
        <form onSubmit={submit} className="grid items-end gap-x-3 sm:grid-cols-[1fr_10rem_1fr_auto]">
          <Field label={t('rules.pattern')}>
            <input className="input input-sm w-full" required minLength={2} value={form.pattern}
              onChange={(e) => setForm({ ...form, pattern: e.target.value })} placeholder="maxima" />
          </Field>
          <Field label={t('rules.action')}>
            <select className="select select-sm w-full" value={form.action}
              onChange={(e) => setForm({ ...form, action: e.target.value as RuleAction })}>
              <option value="category">{t('rules.setCategory')}</option>
              <option value="transfer">{t('rules.asTransfer')}</option>
            </select>
          </Field>
          <Field label={t('tx.category')}>
            <CategorySelect categories={categories.data ?? []} value={form.category_id}
              onChange={(id) => setForm({ ...form, category_id: id })} />
          </Field>
          <button className="btn btn-primary btn-sm mb-1" disabled={create.isPending}>{t('common.add')}</button>
        </form>
        {mine.length > 0 && table(mine)}
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn btn-sm" onClick={() => apply.mutate()} disabled={apply.isPending}>
            {t('rules.apply')}
          </button>
          {apply.data && (
            <span className="text-sm">{t('rules.applied', { count: apply.data.categorized + apply.data.transfers })}</span>
          )}
          <button className="btn btn-ghost btn-sm ml-auto" onClick={() => setShowDefaults(!showDefaults)}>
            {t('rules.defaults', { count: defaults.length })}
          </button>
        </div>
        {showDefaults && table(defaults)}
      </div>
    </section>
  )
}
