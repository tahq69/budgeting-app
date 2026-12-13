import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { api, type Me } from '../api'
import { ErrorAlert } from '../components/ErrorAlert'
import { PreferencesMenu } from '../components/PreferencesMenu'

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
      <form onSubmit={submit}>
        <FieldGroup>
          {login.isError && <ErrorAlert error={t('auth.invalid')} />}
          <Field>
            <FieldLabel htmlFor="username">{t('auth.username')}</FieldLabel>
            <Input id="username" autoComplete="username" autoCapitalize="none" required
              value={username} onChange={(e) => setUsername(e.target.value)} />
          </Field>
          <Field>
            <FieldLabel htmlFor="password">{t('auth.password')}</FieldLabel>
            <Input id="password" type="password" autoComplete="current-password" required
              value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <Button type="submit" className="w-full" disabled={login.isPending}>
            {login.isPending && <Spinner />} {t('auth.signIn')}
          </Button>
        </FieldGroup>
      </form>
    </AuthCard>
  )
}

export function AuthCard({ title, description, children }: {
  title: string
  description?: string
  children: ReactNode
}) {
  const { t } = useTranslation()
  return (
    <div className="bg-muted relative flex min-h-dvh items-center justify-center p-4">
      <div className="absolute top-3 right-3">
        <PreferencesMenu />
      </div>
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardDescription>{t('app.title')}</CardDescription>
          <CardTitle className="text-2xl">{title}</CardTitle>
          {description && <CardDescription>{description}</CardDescription>}
        </CardHeader>
        <CardContent>{children}</CardContent>
      </Card>
    </div>
  )
}
