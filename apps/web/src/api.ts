import i18n from './i18n'

export type AccountType = 'checking' | 'card' | 'savings' | 'investment' | 'cash' | 'loan'
export type DebtKind = 'loan' | 'mortgage' | 'credit_card' | 'leasing' | 'personal' | 'other'

export interface User {
  id: number
  username: string
  display_name: string
  is_active: boolean
}

export interface Household {
  id: number
  name: string
  currency: string
}

export interface Me {
  user: User
  household: Household
}

export interface Account {
  id: number
  name: string
  type: AccountType
  institution: string | null
  identifier: string | null
  currency: string
  owner_user_id: number | null
  opening_balance_cents: number
  balance_cents: number
  is_archived: boolean
}

export type AccountInput = Omit<Account, 'id' | 'balance_cents' | 'is_archived' | 'currency'>

export interface Debt {
  id: number
  name: string
  kind: DebtKind
  lender: string | null
  reference: string | null
  original_amount_cents: number
  current_balance_cents: number
  balance_as_of: string
  annual_rate_pct: number | string
  minimum_payment_cents: number
  payment_day: number | null
  is_closed: boolean
  estimated_balance_cents: number | null
  schedule_rows: number
  schedule_end: string | null
}

export type DebtInput = Omit<Debt, 'id' | 'is_closed' | 'estimated_balance_cents' | 'schedule_rows' | 'schedule_end'>

export interface ScheduleEntry {
  due_on: string
  opening_balance_cents: number
  principal_cents: number
  interest_cents: number
  /** other charges in the instalment: leasing contract fee, VAT, insurance */
  fee_cents: number
}

/** Which cell (0-based, after the date) holds what; null = not in the schedule. */
export interface ScheduleColumns {
  balance: number | null
  principal: number | null
  interest: number | null
  total: number | null
  fees: number[]
}

export interface SchedulePreview {
  width: number
  rows: { line: number; due_on: string; cells: string[] }[]
  guess: ScheduleColumns
}

export interface ScheduleImportResult {
  debt: Debt
  rows: number
  first_due: string
  last_due: string
  total_interest_cents: number
}

export type PayoffStrategy = 'minimum' | 'snowball' | 'avalanche'

export interface PayoffStrategyResult {
  /** baseline: minimum payments only, no extra (for a debt with a bank schedule: that schedule) */
  strategy: 'baseline' | PayoffStrategy
  months: number | null
  debt_free_month: string | null
  total_interest_cents: number
  total_paid_cents: number
  debts: { debt_id: number; order: number; payoff_month: string | null; interest_cents: number }[]
  balances: number[]
  payments: number[]
  interest: number[]
}

export interface PayoffPlan {
  extra_cents: number
  /** the debt "minimum" puts the extra on (the server's default when none was chosen) */
  extra_debt_id: number | null
  strategy: PayoffStrategy
  start_month: string
  monthly_payment_cents: number
  debts: { id: number; name: string; balance_cents: number; annual_rate_pct: number; minimum_payment_cents: number }[]
  strategies: PayoffStrategyResult[]
}

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`api${path}`, {
    method,
    credentials: 'same-origin',
    headers: {
      'Accept-Language': i18n.resolvedLanguage ?? 'ru',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!res.ok) {
    let detail = res.statusText
    try {
      const data = await res.json()
      detail = typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail)
    } catch {
      /* not JSON */
    }
    throw new ApiError(res.status, detail)
  }
  return (res.status === 204 ? undefined : await res.json()) as T
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body ?? {}),
  patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, body),
  put: <T>(path: string, body: unknown) => request<T>('PUT', path, body),
  delete: (path: string) => request<void>('DELETE', path),
}

export type CategoryKind = 'expense' | 'income'

export interface Category {
  id: number
  name_ru: string
  name_en: string
  kind: CategoryKind
  parent_id: number | null
  icon: string | null
}

export interface Transaction {
  id: number
  account_id: number
  booked_on: string
  occurred_at: string | null
  amount_cents: number
  fee_cents: number
  currency: string
  counterparty: string | null
  description: string
  note: string | null
  category_id: number | null
  category_locked: boolean
  transfer_id: number | null
  other_account_id: number | null
  debt_id: number | null
  hint: string | null
  reference: string | null
}

export interface TransactionPage {
  items: Transaction[]
  total: number
  sum_in_cents: number
  sum_out_cents: number
}

export interface ImportPreview {
  source: string
  institution: string
  account_identifier: string | null
  period_start: string | null
  period_end: string | null
  rows: number
  rows_new: number | null
  rows_ignored: number
  opening_balance_cents: number | null
  closing_balance_cents: number | null
  suggested_account_id: number | null
}

export interface ImportResult {
  batch_id: number
  rows_total: number
  rows_imported: number
  rows_duplicate: number
  rows_ignored: number
  categorized: number
  transfers_matched: number
  transfers_by_rule: number
  debt_payments_linked: number
  uncategorized: number
  opening_balance_set: boolean
  statement_closing_cents: number | null
  account_balance_cents: number
  unknown_loans: string[]
}

export interface ImportBatch {
  id: number
  account_id: number
  source: string
  filename: string
  rows_total: number
  rows_imported: number
  rows_skipped: number
  created_at: string
}

export type RuleAction = 'category' | 'transfer'
export type RuleDirection = 'any' | 'out' | 'income'

export interface Rule {
  id: number
  pattern: string
  match_type: 'contains' | 'equals'
  direction: RuleDirection
  action: RuleAction
  category_id: number | null
  target_account_id: number | null
  priority: number
  is_default: boolean
}

export interface SavingsPot {
  account_id: number
  name: string
  type: AccountType
  balance_cents: number
  deposited_cents: number
  withdrawn_cents: number
}

export interface RuleApplyResult {
  categorized: number
  transfers: number
  changes: { rule: Rule; transactions: Transaction[] }[]
}

export interface SavingsMonth {
  month: string
  income_cents: number
  deposited_cents: number
  withdrawn_cents: number
  by_pot: Record<string, number>
}

export interface SavingsReport {
  year: number
  income_cents: number
  deposited_cents: number
  withdrawn_cents: number
  months: SavingsMonth[]
  pots: SavingsPot[]
}

export interface MonthSummary {
  month: string
  income_cents: number
  expense_cents: number
  debt_principal_cents: number
  transfers_cents: number
  savings_in_cents: number
  savings_out_cents: number
  uncategorized_count: number
  by_category: { category_id: number | null; total_cents: number; count: number }[]
}

/** Multipart upload (statement files). */
export async function upload<T>(path: string, form: FormData): Promise<T> {
  const res = await fetch(`api${path}`, {
    method: 'POST',
    body: form,
    credentials: 'same-origin',
    headers: { 'Accept-Language': i18n.resolvedLanguage ?? 'ru' },
  })
  if (!res.ok) {
    let detail = res.statusText
    try {
      const data = await res.json()
      detail = typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail)
    } catch {
      /* not JSON */
    }
    throw new ApiError(res.status, detail)
  }
  return (await res.json()) as T
}

export type RecurringStatus = 'paid' | 'due' | 'overdue' | 'none'

export interface RecurringItem {
  key: string
  name: string
  detected_name: string
  cadence: 'weekly' | 'monthly' | 'quarterly'
  kind: 'bill' | 'loan' | 'savings' | 'transfer'
  amount_cents: number
  amount_varies: boolean
  account_id: number
  category_id: number | null
  debt_id: number | null
  day_of_month: number | null
  payments_count: number
  last_paid_on: string
  last_amount_cents: number
  first_paid_on: string
  active: boolean
  hidden: boolean
  next_due: string | null
  month: {
    status: RecurringStatus
    expected_cents: number
    paid_cents: number
    remaining_cents: number
    next_on: string | null
    paid_on: string[]
  }
}

export interface RecurringReport {
  month: string
  items: RecurringItem[]
  expected_cents: number
  paid_cents: number
  remaining_cents: number
}

export interface ForecastEvent {
  date: string
  name: string
  key: string
  /** signed, from the point of view of account_id */
  amount_cents: number
  account_id: number
  /** a transfer to another everyday account: the total does not change */
  to_account_id: number | null
  kind: 'bill' | 'loan' | 'savings' | 'transfer' | 'income'
  source: 'recurring' | 'schedule' | 'income'
  /** expected before today but not in the imported statements yet */
  late: boolean
}

export interface ForecastAccount {
  account_id: number
  name: string
  balance_cents: number
  as_of: string | null
  lowest_cents: number
  lowest_on: string
}

export interface Forecast {
  today: string
  end: string
  balance_cents: number
  as_of: string | null
  payday: string | null
  payday_name: string | null
  free_until: string
  free_cents: number
  accounts: ForecastAccount[]
  events: ForecastEvent[]
  daily: { date: string; balance_cents: number }[]
}

export interface BackupInfo {
  name: string
  created_at: string
  reason: 'auto' | 'manual' | 'ha' | 'pre-restore' | string
  size_bytes: number
}
