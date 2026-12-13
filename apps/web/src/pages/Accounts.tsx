import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api, type Account, type AccountInput, type AccountType, type User } from '../api'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { ErrorAlert } from '../components/ErrorAlert'
import { MoneyInput } from '../components/MoneyInput'
import { PageHeader } from '../components/PageHeader'
import { formatMoney } from '../format'
import { useAccounts } from '../queries'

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
  const accounts = useAccounts()
  const users = useQuery({ queryKey: ['users'], queryFn: () => api.get<User[]>('/users') })
  const [editing, setEditing] = useState<Account | 'new' | null>(null)
  const userName = (id: number | null) =>
    id === null ? t('common.shared') : (users.data?.find((u) => u.id === id)?.display_name ?? '')

  return (
    <div className="space-y-6">
      <PageHeader title={t('accounts.title')}>
        <Button size="sm" onClick={() => setEditing('new')}><Plus /> {t('accounts.new')}</Button>
      </PageHeader>
      <ErrorAlert error={accounts.error} />
      <Card className="py-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">{t('accounts.name')}</TableHead>
              <TableHead className="hidden sm:table-cell">{t('accounts.type')}</TableHead>
              <TableHead className="hidden sm:table-cell">{t('accounts.owner')}</TableHead>
              <TableHead className="text-right">{t('accounts.balance')}</TableHead>
              <TableHead className="w-10" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {accounts.data?.map((a) => (
              <TableRow key={a.id} className={a.is_archived ? 'opacity-50' : ''}>
                <TableCell className="pl-4">
                  <div className="font-medium">{a.name}</div>
                  <div className="text-muted-foreground text-xs">{a.institution}</div>
                </TableCell>
                <TableCell className="hidden sm:table-cell">
                  <Badge variant="secondary">{t(`accounts.types.${a.type}`)}</Badge>
                  {a.is_archived && <Badge variant="outline" className="ml-1">{t('accounts.archived')}</Badge>}
                </TableCell>
                <TableCell className="hidden sm:table-cell">{userName(a.owner_user_id)}</TableCell>
                <TableCell className="text-right font-medium tabular-nums">{formatMoney(a.balance_cents)}</TableCell>
                <TableCell>
                  <Button variant="ghost" size="icon-sm" onClick={() => setEditing(a)} aria-label={t('common.edit')}>
                    <Pencil />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing === 'new' ? t('accounts.new') : t('common.edit')}</DialogTitle>
          </DialogHeader>
          {editing !== null && (
            <AccountForm account={editing === 'new' ? null : editing} users={users.data ?? []}
              onDone={() => setEditing(null)} />
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

function AccountForm({ account, users, onDone }: { account: Account | null; users: User[]; onDone: () => void }) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const [form, setForm] = useState<AccountInput>(account ?? EMPTY)
  const [archived, setArchived] = useState(account?.is_archived ?? false)
  const done = () => {
    void qc.invalidateQueries({ queryKey: ['accounts'] })
    onDone()
  }
  const save = useMutation({
    mutationFn: () =>
      account ? api.patch(`/accounts/${account.id}`, { ...form, is_archived: archived }) : api.post('/accounts', form),
    onSuccess: done,
  })
  const remove = useMutation({ mutationFn: () => api.delete(`/accounts/${account!.id}`), onSuccess: done })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    save.mutate()
  }
  return (
    <form onSubmit={submit}>
      <FieldGroup>
        <ErrorAlert error={save.error ?? remove.error} />
        <Field>
          <FieldLabel htmlFor="acc-name">{t('accounts.name')}</FieldLabel>
          <Input id="acc-name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="acc-type">{t('accounts.type')}</FieldLabel>
            <NativeSelect id="acc-type" className="w-full" value={form.type}
              onChange={(e) => setForm({ ...form, type: e.target.value as AccountType })}>
              {TYPES.map((ty) => <NativeSelectOption key={ty} value={ty}>{t(`accounts.types.${ty}`)}</NativeSelectOption>)}
            </NativeSelect>
          </Field>
          <Field>
            <FieldLabel htmlFor="acc-inst">{t('accounts.institution')}</FieldLabel>
            <Input id="acc-inst" value={form.institution ?? ''}
              onChange={(e) => setForm({ ...form, institution: e.target.value || null })} />
          </Field>
          <Field>
            <FieldLabel htmlFor="acc-iban">{t('accounts.identifier')}</FieldLabel>
            <Input id="acc-iban" value={form.identifier ?? ''}
              onChange={(e) => setForm({ ...form, identifier: e.target.value || null })} />
          </Field>
          <Field>
            <FieldLabel htmlFor="acc-owner">{t('accounts.owner')}</FieldLabel>
            <NativeSelect id="acc-owner" className="w-full" value={form.owner_user_id ?? ''}
              onChange={(e) => setForm({ ...form, owner_user_id: e.target.value ? Number(e.target.value) : null })}>
              <NativeSelectOption value="">{t('common.shared')}</NativeSelectOption>
              {users.map((u) => <NativeSelectOption key={u.id} value={u.id}>{u.display_name}</NativeSelectOption>)}
            </NativeSelect>
          </Field>
        </div>
        <Field>
          <FieldLabel htmlFor="acc-open">{t('accounts.openingBalance')}</FieldLabel>
          <MoneyInput id="acc-open" value={form.opening_balance_cents}
            onChange={(c) => setForm({ ...form, opening_balance_cents: c ?? 0 })} />
        </Field>
        {account && (
          <Field orientation="horizontal">
            <Switch id="acc-arch" checked={archived} onCheckedChange={setArchived} />
            <FieldLabel htmlFor="acc-arch">{t('accounts.archived')}</FieldLabel>
          </Field>
        )}
      </FieldGroup>
      <DialogFooter className="mt-6">
        {account && (
          <ConfirmDialog
            trigger={<Button type="button" variant="ghost" className="text-destructive sm:mr-auto">{t('common.delete')}</Button>}
            title={t('accounts.deleteTitle', { name: account.name })}
            description={t('accounts.deleteHint')}
            onConfirm={() => remove.mutate()} />
        )}
        <Button type="button" variant="outline" onClick={onDone}>{t('common.cancel')}</Button>
        <Button type="submit" disabled={save.isPending}>{t('common.save')}</Button>
      </DialogFooter>
    </form>
  )
}
