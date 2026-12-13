import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { api, type Me } from '../api'
import { ErrorAlert } from '../components/ErrorAlert'
import { AuthCard } from './Login'

export function Setup() {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const [form, setForm] = useState({
    household_name: t('auth.defaultHousehold'),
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
    <AuthCard title={t('auth.setupTitle')} description={t('auth.setupHint')}>
      <form onSubmit={submit}>
        <FieldGroup>
          <ErrorAlert error={setup.error} />
          <Field>
            <FieldLabel htmlFor="household">{t('auth.householdName')}</FieldLabel>
            <Input id="household" required value={form.household_name} onChange={set('household_name')} />
          </Field>
          <Field>
            <FieldLabel htmlFor="display">{t('auth.displayName')}</FieldLabel>
            <Input id="display" required value={form.display_name} onChange={set('display_name')} />
          </Field>
          <Field>
            <FieldLabel htmlFor="username">{t('auth.username')}</FieldLabel>
            <Input id="username" required autoCapitalize="none" pattern="[A-Za-z0-9_.\-]+"
              value={form.username} onChange={set('username')} />
          </Field>
          <Field>
            <FieldLabel htmlFor="password">{t('auth.password')}</FieldLabel>
            <Input id="password" type="password" required minLength={8} autoComplete="new-password"
              value={form.password} onChange={set('password')} />
            <FieldDescription>{t('auth.passwordHint')}</FieldDescription>
          </Field>
          <Button type="submit" className="w-full" disabled={setup.isPending}>{t('auth.create')}</Button>
        </FieldGroup>
      </form>
    </AuthCard>
  )
}
