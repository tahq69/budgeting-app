import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { api, type User } from '../api'
import { ErrorAlert, Field } from '../components/Field'
import { Rules } from './Rules'

export function Settings() {
  const { t } = useTranslation()
  return (
    <div className="max-w-3xl space-y-6">
      <h1 className="text-2xl font-bold">{t('settings.title')}</h1>
      <Rules />
      <Members />
      <ChangePassword />
    </div>
  )
}

function Members() {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const users = useQuery({ queryKey: ['users'], queryFn: () => api.get<User[]>('/users') })
  const [form, setForm] = useState({ display_name: '', username: '', password: '' })
  const add = useMutation({
    mutationFn: () => api.post('/users', form),
    onSuccess: () => {
      setForm({ display_name: '', username: '', password: '' })
      void qc.invalidateQueries({ queryKey: ['users'] })
    },
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    add.mutate()
  }
  return (
    <section className="card bg-base-100 shadow">
      <div className="card-body">
        <h2 className="card-title">{t('settings.members')}</h2>
        <ul className="list">
          {users.data?.map((u) => (
            <li key={u.id} className="list-row">
              <span className="font-medium">{u.display_name}</span>
              <span className="text-base-content/60">{u.username}</span>
            </li>
          ))}
        </ul>
        <form onSubmit={submit} className="mt-2">
          <h3 className="font-semibold">{t('settings.addMember')}</h3>
          <ErrorAlert error={add.error} />
          {add.isSuccess && <div className="alert alert-success alert-soft">{t('settings.memberAdded')}</div>}
          <div className="grid gap-x-3 sm:grid-cols-3">
            <Field label={t('auth.displayName')}>
              <input className="input w-full" required value={form.display_name}
                onChange={(e) => setForm({ ...form, display_name: e.target.value })} />
            </Field>
            <Field label={t('auth.username')}>
              <input className="input w-full" required autoCapitalize="none" pattern="[A-Za-z0-9_.\-]+"
                value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
            </Field>
            <Field label={t('auth.password')}>
              <input className="input w-full" type="password" required minLength={8} autoComplete="new-password"
                value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
            </Field>
          </div>
          <button className="btn btn-primary btn-sm mt-3" disabled={add.isPending}>{t('common.add')}</button>
        </form>
      </div>
    </section>
  )
}

function ChangePassword() {
  const { t } = useTranslation()
  const [form, setForm] = useState({ current_password: '', new_password: '' })
  const change = useMutation({
    mutationFn: () => api.post('/auth/password', form),
    onSuccess: () => setForm({ current_password: '', new_password: '' }),
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    change.mutate()
  }
  return (
    <section className="card bg-base-100 shadow">
      <form className="card-body" onSubmit={submit}>
        <h2 className="card-title">{t('settings.changePassword')}</h2>
        <ErrorAlert error={change.error} />
        {change.isSuccess && <div className="alert alert-success alert-soft">{t('settings.passwordChanged')}</div>}
        <Field label={t('settings.currentPassword')}>
          <input className="input w-full" type="password" required autoComplete="current-password"
            value={form.current_password} onChange={(e) => setForm({ ...form, current_password: e.target.value })} />
        </Field>
        <Field label={t('settings.newPassword')}>
          <input className="input w-full" type="password" required minLength={8} autoComplete="new-password"
            value={form.new_password} onChange={(e) => setForm({ ...form, new_password: e.target.value })} />
        </Field>
        <div className="card-actions">
          <button className="btn btn-primary btn-sm" disabled={change.isPending}>{t('common.save')}</button>
        </div>
      </form>
    </section>
  )
}
