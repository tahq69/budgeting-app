import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table'
import { api, type Rule, type RuleAction, type RuleApplyResult } from '../../api'
import { CategorySelect } from '../../components/CategorySelect'
import { ErrorAlert } from '../../components/ErrorAlert'
import { categoryLabel, useCategories } from '../../queries'
import { RuleApplyDialog } from './RuleApplyDialog'
import { SettingsPage } from './SettingsPage'

export function RulesSettings() {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const categories = useCategories()
  const rules = useQuery({ queryKey: ['rules'], queryFn: () => api.get<Rule[]>('/rules') })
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
  const [applied, setApplied] = useState<RuleApplyResult | null>(null)
  const apply = useMutation({
    mutationFn: () => api.post<RuleApplyResult>('/rules/apply'),
    onSuccess: (r) => {
      if (r.changes.length > 0) setApplied(r)
      else toast.info(t('rules.applied', { count: 0 }))
      refresh()
    },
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
    <Table>
      <TableBody>
        {list.map((r) => (
          <TableRow key={r.id}>
            <TableCell>
              <code className="bg-muted rounded px-1.5 py-0.5 text-xs">{r.pattern}</code>
              {r.match_type === 'equals' && <Badge variant="outline" className="ml-1">=</Badge>}
            </TableCell>
            <TableCell>{target(r)}</TableCell>
            <TableCell className="w-10 text-right">
              <Button variant="ghost" size="icon-sm" onClick={() => remove.mutate(r.id)} aria-label={t('common.delete')}>
                <Trash2 />
              </Button>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )

  return (
    <SettingsPage section="rules">
      <ErrorAlert error={create.error ?? remove.error ?? apply.error} />
      <Card>
        <CardHeader>
          <CardTitle>{t('rules.mine')}</CardTitle>
          <CardAction>
            <Button variant="outline" size="sm" className="h-auto min-h-8 py-1 whitespace-normal"
              onClick={() => apply.mutate()} disabled={apply.isPending}>
              {t('rules.apply')}
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={submit} className="grid items-end gap-3 sm:grid-cols-[1fr_11rem_1fr_auto]">
            <Field>
              <FieldLabel htmlFor="r-pattern">{t('rules.pattern')}</FieldLabel>
              <Input id="r-pattern" required minLength={2} value={form.pattern} placeholder="maxima"
                onChange={(e) => setForm({ ...form, pattern: e.target.value })} />
            </Field>
            <Field>
              <FieldLabel htmlFor="r-action">{t('rules.action')}</FieldLabel>
              <NativeSelect id="r-action" className="w-full" value={form.action}
                onChange={(e) => setForm({ ...form, action: e.target.value as RuleAction })}>
                <NativeSelectOption value="category">{t('rules.setCategory')}</NativeSelectOption>
                <NativeSelectOption value="transfer">{t('rules.asTransfer')}</NativeSelectOption>
              </NativeSelect>
            </Field>
            <Field>
              <FieldLabel htmlFor="r-cat">{t('tx.category')}</FieldLabel>
              <CategorySelect id="r-cat" categories={categories.data ?? []} value={form.category_id}
                onChange={(id) => setForm({ ...form, category_id: id })} />
            </Field>
            <Button type="submit" disabled={create.isPending}>{t('common.add')}</Button>
          </form>
          {mine.length > 0 ? table(mine) : <p className="text-muted-foreground text-sm">{t('rules.none')}</p>}
        </CardContent>
      </Card>
      <Collapsible>
        <Card>
          <CardHeader>
            <CardTitle>{t('rules.defaults', { count: defaults.length })}</CardTitle>
            <CardDescription>{t('rules.defaultsHint')}</CardDescription>
            <CardAction>
              <CollapsibleTrigger asChild>
                <Button variant="ghost" size="sm">{t('rules.show')}</Button>
              </CollapsibleTrigger>
            </CardAction>
          </CardHeader>
          <CollapsibleContent>
            <CardContent>{table(defaults)}</CardContent>
          </CollapsibleContent>
        </Card>
      </Collapsible>
      <RuleApplyDialog result={applied} onClose={() => setApplied(null)} />
    </SettingsPage>
  )
}
