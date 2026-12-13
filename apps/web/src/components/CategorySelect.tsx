import { Check, ChevronsUpDown } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import type { Category, CategoryKind } from '../api'
import { categoryLabel, categoryName } from '../queries'

/** Plain "contains" search (cmdk's default fuzzy match is too loose for category names). */
function containsFilter(value: string, search: string, keywords?: string[]): number {
  const needle = search.trim().toLowerCase()
  if (!needle) return 1
  return [value, ...(keywords ?? [])].some((v) => v.toLowerCase().includes(needle)) ? 1 : 0
}

/**
 * Searchable category picker: the shadcn Combobox pattern (Popover + Command).
 * Type to filter, e.g. "топ" finds "Транспорт / Топливо". Sub-categories are listed under their
 * parent and also match on the parent's name.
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
  uncategorizedOption,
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
  /** For filters: an extra "No category" item, besides the empty value (e.g. "All categories"). */
  uncategorizedOption?: { selected: boolean; onSelect: () => void }
  id?: string
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const kinds: CategoryKind[] = kind ? [kind] : ['expense', 'income']
  const byId = new Map(categories.map((c) => [c.id, c]))
  const selected = value !== null ? byId.get(value) : undefined
  const parent = selected?.parent_id ? byId.get(selected.parent_id) : undefined
  const noneLabel = emptyLabel ?? t('tx.noCategory')
  const uncategorizedSelected = uncategorizedOption?.selected ?? false

  const pick = (next: number | null) => {
    onChange(next)
    setOpen(false)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          size={size === 'sm' ? 'sm' : 'default'}
          className={cn(
            'w-full justify-between font-normal',
            !selected && !uncategorizedSelected && 'text-muted-foreground',
            highlightEmpty && !selected && 'border-warning',
            className,
          )}
        >
          <span className="truncate">
            {selected ? (
              <>
                {parent && <span className="text-muted-foreground">{categoryName(parent)} / </span>}
                {categoryName(selected)}
              </>
            ) : uncategorizedSelected ? (
              t('tx.noCategory')
            ) : (
              noneLabel
            )}
          </span>
          <ChevronsUpDown className="opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-(--radix-popover-trigger-width) min-w-64 p-0" align="start">
        <Command filter={containsFilter}>
          <CommandInput placeholder={t('tx.searchCategory')} className="h-9" />
          <CommandList>
            <CommandEmpty>{t('tx.noCategoryFound')}</CommandEmpty>
            <CommandGroup>
              <CommandItem value={`__none__ ${noneLabel}`} onSelect={() => pick(null)}>
                <span className="text-muted-foreground">{noneLabel}</span>
                <Check className={cn('ml-auto', value === null && !uncategorizedSelected ? 'opacity-100' : 'opacity-0')} />
              </CommandItem>
              {uncategorizedOption && (
                <CommandItem value={`__uncategorized__ ${t('tx.noCategory')}`}
                  onSelect={() => { uncategorizedOption.onSelect(); setOpen(false) }}>
                  <span>{t('tx.noCategory')}</span>
                  <Check className={cn('ml-auto', uncategorizedSelected ? 'opacity-100' : 'opacity-0')} />
                </CommandItem>
              )}
            </CommandGroup>
            {kinds.map((k) => (
              <div key={k}>
                <CommandSeparator />
                <CommandGroup heading={t(`tx.kinds.${k}`)}>
                  {categories
                    .filter((r) => r.parent_id === null && r.kind === k)
                    .flatMap((root) => [root, ...categories.filter((c) => c.parent_id === root.id)])
                    .map((c) => {
                      const isChild = c.parent_id !== null
                      const path = categoryLabel(categories, c.id)
                      return (
                        <CommandItem key={c.id} value={`${c.id} ${path}`} keywords={[path, c.name_ru, c.name_en]} onSelect={() => pick(c.id)}>
                          <span className={cn(isChild && 'pl-4')}>{categoryName(c)}</span>
                          <Check className={cn('ml-auto', value === c.id ? 'opacity-100' : 'opacity-0')} />
                        </CommandItem>
                      )
                    })}
                </CommandGroup>
              </div>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
