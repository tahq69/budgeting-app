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
import { categoryName, useCategories } from '../../queries'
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
  const { t, i18n } = useTranslation()
  const refresh = useRefresh()
  const [editing, setEditing] = useState(false)
  const [names, setNames] = useState({ name_ru: cat.name_ru, name_en: cat.name_en })
  const rename = useMutation({
    mutationFn: () => api.patch(`/categories/${cat.id}`, names),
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
      <form className="flex items-start gap-1 py-1" onSubmit={(e) => { e.preventDefault(); rename.mutate() }}>
        <NameInputs value={names} onChange={setNames} />
        <Button type="submit" variant="ghost" size="icon-sm" aria-label={t('common.save')}><Check /></Button>
        <Button type="button" variant="ghost" size="icon-sm" aria-label={t('common.cancel')}
          onClick={() => { setEditing(false); setNames({ name_ru: cat.name_ru, name_en: cat.name_en }) }}><X /></Button>
      </form>
    )
  }
  return (
    <div className="group hover:bg-muted/50 flex items-center gap-2 rounded-md px-2 py-1">
      <span className={cn('flex-1', isRoot ? 'font-medium' : 'text-sm')}>
        {categoryName(cat)}
        <span className="text-muted-foreground ml-2 text-xs font-normal">
          {i18n.resolvedLanguage === 'en' ? cat.name_ru : cat.name_en}
        </span>
      </span>
      {count > 0 && <Badge variant="secondary" title={t('categories.used')}>{count}</Badge>}
      <Button variant="ghost" size="icon-xs" className="opacity-50 group-hover:opacity-100"
        onClick={() => setEditing(true)} aria-label={t('common.edit')}><Pencil /></Button>
      <ConfirmDialog
        trigger={<Button variant="ghost" size="icon-xs" className="text-destructive opacity-50 group-hover:opacity-100"
          aria-label={t('common.delete')}><Trash2 /></Button>}
        title={t('categories.deleteTitle', { name: categoryName(cat) })}
        description={isRoot ? t('categories.confirmRootDelete', { count }) : t('categories.confirmDelete', { count })}
        onConfirm={() => remove.mutate()} />
    </div>
  )
}

function AddForm({ kind, parentId, small }: { kind: CategoryKind; parentId: number | null; small?: boolean }) {
  const { t } = useTranslation()
  const refresh = useRefresh()
  const [open, setOpen] = useState(false)
  const [names, setNames] = useState(EMPTY_NAMES)
  const add = useMutation({
    mutationFn: () => api.post('/categories', { ...names, kind, parent_id: parentId }),
    onSuccess: () => {
      setNames(EMPTY_NAMES)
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
    <form onSubmit={submit} className="flex items-start gap-1 py-1">
      <NameInputs value={names} onChange={setNames} />
      <Button type="submit" size="sm" disabled={add.isPending}>{t('common.add')}</Button>
      <Button type="button" variant="ghost" size="icon-sm" onClick={() => setOpen(false)}><X /></Button>
    </form>
  )
}

type Names = { name_ru: string; name_en: string }

const EMPTY_NAMES: Names = { name_ru: '', name_en: '' }

/** Russian and English name fields; both are required. The current UI language comes first. */
function NameInputs({ value, onChange }: { value: Names; onChange: (value: Names) => void }) {
  const { t, i18n } = useTranslation()
  const keys: (keyof Names)[] = i18n.resolvedLanguage === 'en' ? ['name_en', 'name_ru'] : ['name_ru', 'name_en']
  return (
    <div className="grid flex-1 gap-1 sm:grid-cols-2">
      {keys.map((key, i) => {
        const label = t(key === 'name_ru' ? 'categories.nameRu' : 'categories.nameEn')
        return (
          <Input key={key} className="h-8" required autoFocus={i === 0} lang={key.slice(-2)}
            placeholder={label} aria-label={label}
            value={value[key]} onChange={(e) => onChange({ ...value, [key]: e.target.value })} />
        )
      })}
    </div>
  )
}
