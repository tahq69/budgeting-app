import { useQuery } from '@tanstack/react-query'
import { api, type Account, type Category } from './api'
import i18n from './i18n'

export function useAccounts() {
  return useQuery({ queryKey: ['accounts'], queryFn: () => api.get<Account[]>('/accounts') })
}

export function useCategories() {
  return useQuery({ queryKey: ['categories'], queryFn: () => api.get<Category[]>('/categories') })
}

/** The category's name in the current UI language. */
export function categoryName(cat: Category): string {
  return i18n.resolvedLanguage === 'en' ? cat.name_en : cat.name_ru
}

/** "Транспорт / Топливо" for a child category, just the name for a top-level one. */
export function categoryLabel(categories: Category[] | undefined, id: number | null): string {
  if (id === null || !categories) return ''
  const cat = categories.find((c) => c.id === id)
  if (!cat) return ''
  const parent = cat.parent_id ? categories.find((c) => c.id === cat.parent_id) : undefined
  return parent ? `${categoryName(parent)} / ${categoryName(cat)}` : categoryName(cat)
}

/** Top-level category id for roll-ups. */
export function rootCategoryId(categories: Category[] | undefined, id: number | null): number | null {
  if (id === null || !categories) return id
  return categories.find((c) => c.id === id)?.parent_id ?? id
}

export function currentMonth(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}
