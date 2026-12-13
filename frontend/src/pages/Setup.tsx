import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { api, type Me } from '../api'
import { ErrorAlert, Field } from '../components/Field'
import { AuthCard } from './Login'

export function Setup() {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const [form, setForm] = useState({
    household_name: 'Семейный бюджет',
    display_name: '',
    username: '',
    password: '',
  })
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [k]: e.target.value })
  const setup = useMutation({
    mutationFn: () => api.post<Me>('/auth/setup', form),
    onSuccess: (me) => {
      qc.setQueryData(['setup'], { needs_setup: false })
      qc.setQueryData(['me'], me)
    },
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    setup.mutate()
  }
  return (
    <AuthCard title={t('auth.setupTitle')}>
      <p className="text-base-content/70 text-sm">{t('auth.setupHint')}</p>
      <form onSubmit={submit} className="space-y-1">
        <ErrorAlert error={setup.error} />
        <Field label={t('auth.householdName')}>
          <input className="input w-full" required value={form.household_name} onChange={set('household_name')} />
        </Field>
        <Field label={t('auth.displayName')}>
          <input className="input w-full" required value={form.display_name} onChange={set('display_name')} />
        </Field>
        <Field label={t('auth.username')}>
          <input className="input w-full" required autoCapitalize="none" pattern="[A-Za-z0-9_.\-]+"
            value={form.username} onChange={set('username')} />
        </Field>
        <Field label={t('auth.password')} hint="≥ 8">
          <input className="input w-full" type="password" required minLength={8}
            autoComplete="new-password" value={form.password} onChange={set('password')} />
        </Field>
        <button className="btn btn-primary mt-4 w-full" disabled={setup.isPending}>
          {t('auth.create')}
        </button>
      </form>
    </AuthCard>
  )
}
