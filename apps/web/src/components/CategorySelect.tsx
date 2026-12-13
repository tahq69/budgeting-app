import { useTranslation } from 'react-i18next'
import { NativeSelect, NativeSelectOptGroup, NativeSelectOption } from '@/components/ui/native-select'
import { cn } from '@/lib/utils'
import type { Category, CategoryKind } from '../api'

/**
 * Category picker grouped by parent. A native select (shadcn NativeSelect) because the list is
 * long and the phone's own picker handles that best.
 */
export function CategorySelect({
  categories,
  value,
  onChange,
  kind,
  size = 'default',
  className,
  emptyLabel,
  highlightEmpty,
  id,
}: {
  categories: Category[]
  value: number | null
  onChange: (id: number | null) => void
  kind?: CategoryKind
  size?: 'sm' | 'default'
  className?: string
  emptyLabel?: string
  highlightEmpty?: boolean
  id?: string
}) {
  const { t } = useTranslation()
  const kinds: CategoryKind[] = kind ? [kind] : ['expense', 'income']
  return (
    <NativeSelect
      id={id}
      size={size}
      className={cn('w-full', highlightEmpty && value === null && 'border-warning', className)}
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}
    >
      <NativeSelectOption value="">{emptyLabel ?? t('tx.noCategory')}</NativeSelectOption>
      {kinds.map((k) => (
        <NativeSelectOptGroup key={k} label={t(`tx.kinds.${k}`)}>
          {categories
            .filter((r) => r.parent_id === null && r.kind === k)
            .flatMap((r) => [
              <NativeSelectOption key={r.id} value={r.id}>{r.name}</NativeSelectOption>,
              ...categories
                .filter((c) => c.parent_id === r.id)
                .map((c) => (
                  <NativeSelectOption key={c.id} value={c.id}>{'   '}{c.name}</NativeSelectOption>
                )),
            ])}
        </NativeSelectOptGroup>
      ))}
    </NativeSelect>
  )
}
