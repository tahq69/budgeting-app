import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { api, type Me } from '../api'
import { ErrorAlert, Field } from '../components/Field'

export function Login() {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const login = useMutation({
    mutationFn: () => api.post<Me>('/auth/login', { username, password }),
    onSuccess: (me) => qc.setQueryData(['me'], me),
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    login.mutate()
  }
  return (
    <AuthCard title={t('auth.login')}>
      <form onSubmit={submit} className="space-y-2">
        {login.isError && <ErrorAlert error={t('auth.invalid')} />}
        <Field label={t('auth.username')}>
          <input className="input w-full" autoComplete="username" autoCapitalize="none" required
            value={username} onChange={(e) => setUsername(e.target.value)} />
        </Field>
        <Field label={t('auth.password')}>
          <input className="input w-full" type="password" autoComplete="current-password" required
            value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <button className="btn btn-primary mt-4 w-full" disabled={login.isPending}>
          {t('auth.signIn')}
        </button>
      </form>
    </AuthCard>
  )
}

export function AuthCard({ title, children }: { title: string; children: React.ReactNode }) {
  const { t } = useTranslation()
  return (
    <div className="bg-base-200 flex min-h-dvh items-center justify-center p-4">
      <div className="card bg-base-100 w-full max-w-sm shadow">
        <div className="card-body">
          <div className="text-base-content/60 text-sm">{t('app.title')}</div>
          <h1 className="card-title text-2xl">{title}</h1>
          {children}
        </div>
      </div>
    </div>
  )
}
