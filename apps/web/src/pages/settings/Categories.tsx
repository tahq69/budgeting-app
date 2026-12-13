import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { api, type Category, type CategoryKind } from '../../api'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { ErrorAlert } from '../../components/ErrorAlert'
import { useCategories } from '../../queries'
import { SettingsPage } from './SettingsPage'

export function CategoriesSettings() {
  const { t } = useTranslation()
  const categories = useCategories()
  const usage = useQuery({
    queryKey: ['categories', 'usage'],
    queryFn: () => api.get<Record<string, number>>('/categories/usage'),
  })
  return (
    <SettingsPage section="categories">
      <ErrorAlert error={categories.error} />
      <div className="grid gap-4 lg:grid-cols-2">
        {(['expense', 'income'] as CategoryKind[]).map((kind) => (
          <Card key={kind} className="self-start">
            <CardHeader><CardTitle>{t(`tx.kinds.${kind}`)}</CardTitle></CardHeader>
            <CardContent className="space-y-1">
              {(categories.data ?? [])
                .filter((c) => c.kind === kind && c.parent_id === null)
                .map((root) => (
                  <div key={root.id}>
                    <Row cat={root} usage={usage.data} />
                    <div className="ml-3 border-l pl-3">
                      {(categories.data ?? [])
                        .filter((c) => c.parent_id === root.id)
                        .map((child) => <Row key={child.id} cat={child} usage={usage.data} />)}
                      <AddForm kind={kind} parentId={root.id} small />
                    </div>
                  </div>
                ))}
              <AddForm kind={kind} parentId={null} />
            </CardContent>
          </Card>
        ))}
      </div>
    </SettingsPage>
  )
}

function useRefresh() {
  const qc = useQueryClient()
  return () => {
    void qc.invalidateQueries({ queryKey: ['categories'] })
    void qc.invalidateQueries({ queryKey: ['rules'] })
    void qc.invalidateQueries({ queryKey: ['transactions'] })
    void qc.invalidateQueries({ queryKey: ['summary'] })
  }
}

function Row({ cat, usage }: { cat: Category; usage?: Record<string, number> }) {
  const { t } = useTranslation()
  const refresh = useRefresh()
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(cat.name)
  const rename = useMutation({
    mutationFn: () => api.patch(`/categories/${cat.id}`, { name }),
    onSuccess: () => {
      setEditing(false)
      refresh()
    },
    onError: (e) => toast.error(e.message),
  })
  const remove = useMutation({ mutationFn: () => api.delete(`/categories/${cat.id}`), onSuccess: refresh })
  const count = usage?.[String(cat.id)] ?? 0
  const isRoot = cat.parent_id === null

  if (editing) {
    return (
      <form className="flex items-center gap-1 py-1" onSubmit={(e) => { e.preventDefault(); rename.mutate() }}>
        <Input className="h-8" autoFocus required value={name} onChange={(e) => setName(e.target.value)} />
        <Button type="submit" variant="ghost" size="icon-sm" aria-label={t('common.save')}><Check /></Button>
        <Button type="button" variant="ghost" size="icon-sm" aria-label={t('common.cancel')}
          onClick={() => { setEditing(false); setName(cat.name) }}><X /></Button>
      </form>
    )
  }
  return (
    <div className="group hover:bg-muted/50 flex items-center gap-2 rounded-md px-2 py-1">
      <span className={cn('flex-1', isRoot ? 'font-medium' : 'text-sm')}>{cat.name}</span>
      {count > 0 && <Badge variant="secondary" title={t('categories.used')}>{count}</Badge>}
      <Button variant="ghost" size="icon-xs" className="opacity-50 group-hover:opacity-100"
        onClick={() => setEditing(true)} aria-label={t('common.edit')}><Pencil /></Button>
      <ConfirmDialog
        trigger={<Button variant="ghost" size="icon-xs" className="text-destructive opacity-50 group-hover:opacity-100"
          aria-label={t('common.delete')}><Trash2 /></Button>}
        title={t('categories.deleteTitle', { name: cat.name })}
        description={isRoot ? t('categories.confirmRootDelete', { count }) : t('categories.confirmDelete', { count })}
        onConfirm={() => remove.mutate()} />
    </div>
  )
}

function AddForm({ kind, parentId, small }: { kind: CategoryKind; parentId: number | null; small?: boolean }) {
  const { t } = useTranslation()
  const refresh = useRefresh()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const add = useMutation({
    mutationFn: () => api.post('/categories', { name, kind, parent_id: parentId }),
    onSuccess: () => {
      setName('')
      setOpen(false)
      refresh()
    },
    onError: (e) => toast.error(e.message),
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    add.mutate()
  }
  if (!open) {
    return (
      <Button variant="ghost" size={small ? 'xs' : 'sm'} className={cn(small && 'text-muted-foreground', !small && 'mt-2')}
        onClick={() => setOpen(true)}>
        <Plus /> {small ? t('categories.addSub') : t('categories.add')}
      </Button>
    )
  }
  return (
    <form onSubmit={submit} className="flex items-center gap-1 py-1">
      <Input className="h-8" autoFocus required placeholder={t('categories.name')} value={name}
        onChange={(e) => setName(e.target.value)} />
      <Button type="submit" size="sm" disabled={add.isPending}>{t('common.add')}</Button>
      <Button type="button" variant="ghost" size="icon-sm" onClick={() => setOpen(false)}><X /></Button>
    </form>
  )
}
