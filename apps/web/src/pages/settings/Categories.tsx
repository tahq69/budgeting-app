import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { api, type Category, type CategoryKind } from '../../api'
import { ErrorAlert } from '../../components/Field'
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
          <section key={kind} className="card bg-base-100 shadow">
            <div className="card-body gap-1 p-4">
              <h2 className="card-title text-base">{t(`tx.kinds.${kind}`)}</h2>
              {(categories.data ?? [])
                .filter((c) => c.kind === kind && c.parent_id === null)
                .map((root) => (
                  <div key={root.id}>
                    <Row cat={root} usage={usage.data} />
                    <div className="border-base-200 ml-4 border-l pl-2">
                      {(categories.data ?? [])
                        .filter((c) => c.parent_id === root.id)
                        .map((child) => <Row key={child.id} cat={child} usage={usage.data} />)}
                      <AddForm kind={kind} parentId={root.id} small />
                    </div>
                  </div>
                ))}
              <AddForm kind={kind} parentId={null} />
            </div>
          </section>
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
  })
  const remove = useMutation({ mutationFn: () => api.delete(`/categories/${cat.id}`), onSuccess: refresh })
  const count = usage?.[String(cat.id)] ?? 0
  const confirmDelete = () => {
    const msg = cat.parent_id === null ? t('categories.confirmRootDelete', { name: cat.name, count })
      : t('categories.confirmDelete', { name: cat.name, count })
    if (window.confirm(msg)) remove.mutate()
  }

  if (editing) {
    return (
      <form className="flex items-center gap-1 py-1"
        onSubmit={(e) => { e.preventDefault(); rename.mutate() }}>
        <input className="input input-xs flex-1" autoFocus required value={name}
          onChange={(e) => setName(e.target.value)} />
        <button className="btn btn-ghost btn-xs" aria-label={t('common.save')}><Check size={14} /></button>
        <button type="button" className="btn btn-ghost btn-xs" aria-label={t('common.cancel')}
          onClick={() => { setEditing(false); setName(cat.name) }}><X size={14} /></button>
        {rename.error && <span className="text-error text-xs">{rename.error.message}</span>}
      </form>
    )
  }
  return (
    <div className="group hover:bg-base-200 flex items-center gap-2 rounded px-1 py-1">
      <span className={`flex-1 ${cat.parent_id === null ? 'font-medium' : 'text-sm'}`}>{cat.name}</span>
      {count > 0 && <span className="badge badge-ghost badge-sm" title={t('categories.used')}>{count}</span>}
      <button className="btn btn-ghost btn-xs opacity-60 group-hover:opacity-100" onClick={() => setEditing(true)}
        aria-label={t('common.edit')}><Pencil size={13} /></button>
      <button className="btn btn-ghost btn-xs text-error opacity-60 group-hover:opacity-100" onClick={confirmDelete}
        aria-label={t('common.delete')}><Trash2 size={13} /></button>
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
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    add.mutate()
  }
  if (!open) {
    return (
      <button className={`btn btn-ghost ${small ? 'btn-xs text-base-content/50' : 'btn-sm mt-2 self-start'}`}
        onClick={() => setOpen(true)}>
        <Plus size={small ? 12 : 14} /> {small ? t('categories.addSub') : t('categories.add')}
      </button>
    )
  }
  return (
    <form onSubmit={submit} className="flex items-center gap-1 py-1">
      <input className="input input-xs flex-1" autoFocus required placeholder={t('categories.name')}
        value={name} onChange={(e) => setName(e.target.value)} />
      <button className="btn btn-primary btn-xs" disabled={add.isPending}>{t('common.add')}</button>
      <button type="button" className="btn btn-ghost btn-xs" onClick={() => setOpen(false)}><X size={14} /></button>
      {add.error && <span className="text-error text-xs">{add.error.message}</span>}
    </form>
  )
}
