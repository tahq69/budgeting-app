import { useMutation } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { api, type Me } from '../../api'
import { ErrorAlert, Field } from '../../components/Field'
import { SettingsPage } from './SettingsPage'

export function ProfileSettings({ me }: { me: Me }) {
  const { t } = useTranslation()
  return (
    <SettingsPage section="profile">
      <section className="card bg-base-100 shadow">
        <div className="card-body">
          <div className="grid grid-cols-[8rem_1fr] gap-y-1 text-sm">
            <span className="text-base-content/60">{t('auth.displayName')}</span><span>{me.user.display_name}</span>
            <span className="text-base-content/60">{t('auth.username')}</span><span>{me.user.username}</span>
            <span className="text-base-content/60">{t('auth.householdName')}</span><span>{me.household.name}</span>
          </div>
        </div>
      </section>
      <ChangePassword />
    </SettingsPage>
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
