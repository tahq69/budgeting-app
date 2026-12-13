import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table'
import { api, type User } from '../../api'
import { ErrorAlert } from '../../components/ErrorAlert'
import { SettingsPage } from './SettingsPage'

const EMPTY = { display_name: '', username: '', password: '' }

export function MembersSettings() {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const users = useQuery({ queryKey: ['users'], queryFn: () => api.get<User[]>('/users') })
  const [form, setForm] = useState(EMPTY)
  const add = useMutation({
    mutationFn: () => api.post('/users', form),
    onSuccess: () => {
      setForm(EMPTY)
      toast.success(t('settings.memberAdded'))
      void qc.invalidateQueries({ queryKey: ['users'] })
    },
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    add.mutate()
  }
  return (
    <SettingsPage section="members">
      <Card className="py-0">
        <Table>
          <TableBody>
            {users.data?.map((u) => (
              <TableRow key={u.id}>
                <TableCell className="pl-4 font-medium">{u.display_name}</TableCell>
                <TableCell className="text-muted-foreground">{u.username}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
      <Card>
        <CardHeader><CardTitle>{t('settings.addMember')}</CardTitle></CardHeader>
        <CardContent>
          <form onSubmit={submit}>
            <FieldGroup>
              <ErrorAlert error={add.error} />
              <div className="grid gap-4 sm:grid-cols-3">
                <Field>
                  <FieldLabel htmlFor="m-name">{t('auth.displayName')}</FieldLabel>
                  <Input id="m-name" required value={form.display_name}
                    onChange={(e) => setForm({ ...form, display_name: e.target.value })} />
                </Field>
                <Field>
                  <FieldLabel htmlFor="m-user">{t('auth.username')}</FieldLabel>
                  <Input id="m-user" required autoCapitalize="none" pattern="[A-Za-z0-9_.\-]+"
                    value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
                </Field>
                <Field>
                  <FieldLabel htmlFor="m-pass">{t('auth.password')}</FieldLabel>
                  <Input id="m-pass" type="password" required minLength={8} autoComplete="new-password"
                    value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
                </Field>
              </div>
              <div><Button type="submit" disabled={add.isPending}>{t('common.add')}</Button></div>
            </FieldGroup>
          </form>
        </CardContent>
      </Card>
    </SettingsPage>
  )
}
