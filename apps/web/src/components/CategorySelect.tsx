import { useTranslation } from 'react-i18next'
import type { Category, CategoryKind } from '../api'

/** Category dropdown grouped by parent. Shows both kinds unless `kind` is given. */
export function CategorySelect({
  categories,
  value,
  onChange,
  kind,
  className = 'select select-sm w-full',
  emptyLabel,
}: {
  categories: Category[]
  value: number | null
  onChange: (id: number | null) => void
  kind?: CategoryKind
  className?: string
  emptyLabel?: string
}) {
  const { t } = useTranslation()
  const roots = categories.filter((c) => c.parent_id === null && (!kind || c.kind === kind))
  const kinds: CategoryKind[] = kind ? [kind] : ['expense', 'income']
  return (
    <select
      className={className}
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}
    >
      <option value="">{emptyLabel ?? t('tx.noCategory')}</option>
      {kinds.map((k) => (
        <optgroup key={k} label={t(`tx.kinds.${k}`)}>
          {roots
            .filter((r) => r.kind === k)
            .flatMap((r) => [
              <option key={r.id} value={r.id}>{r.name}</option>,
              ...categories
                .filter((c) => c.parent_id === r.id)
                .map((c) => (
                  <option key={c.id} value={c.id}>{'   '}{c.name}</option>
                )),
            ])}
        </optgroup>
      ))}
    </select>
  )
}
