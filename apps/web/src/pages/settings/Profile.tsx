import { useMutation } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { api, type Me } from '../../api'
import { ErrorAlert } from '../../components/ErrorAlert'
import { SettingsPage } from './SettingsPage'

export function ProfileSettings({ me }: { me: Me }) {
  const { t } = useTranslation()
  const [form, setForm] = useState({ current_password: '', new_password: '' })
  const change = useMutation({
    mutationFn: () => api.post('/auth/password', form),
    onSuccess: () => {
      setForm({ current_password: '', new_password: '' })
      toast.success(t('settings.passwordChanged'))
    },
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    change.mutate()
  }
  return (
    <SettingsPage section="profile">
      <Card>
        <CardContent>
          <dl className="grid grid-cols-[10rem_1fr] gap-y-2 text-sm">
            <dt className="text-muted-foreground">{t('auth.displayName')}</dt><dd>{me.user.display_name}</dd>
            <dt className="text-muted-foreground">{t('auth.username')}</dt><dd>{me.user.username}</dd>
            <dt className="text-muted-foreground">{t('auth.householdName')}</dt><dd>{me.household.name}</dd>
          </dl>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>{t('settings.changePassword')}</CardTitle></CardHeader>
        <CardContent>
          <form onSubmit={submit}>
            <FieldGroup>
              <ErrorAlert error={change.error} />
              <Field>
                <FieldLabel htmlFor="p-cur">{t('settings.currentPassword')}</FieldLabel>
                <Input id="p-cur" type="password" required autoComplete="current-password" value={form.current_password}
                  onChange={(e) => setForm({ ...form, current_password: e.target.value })} />
              </Field>
              <Field>
                <FieldLabel htmlFor="p-new">{t('settings.newPassword')}</FieldLabel>
                <Input id="p-new" type="password" required minLength={8} autoComplete="new-password" value={form.new_password}
                  onChange={(e) => setForm({ ...form, new_password: e.target.value })} />
              </Field>
              <div><Button type="submit" disabled={change.isPending}>{t('common.save')}</Button></div>
            </FieldGroup>
          </form>
        </CardContent>
      </Card>
    </SettingsPage>
  )
}
