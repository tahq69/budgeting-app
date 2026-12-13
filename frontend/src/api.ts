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
}

export type DebtInput = Omit<Debt, 'id' | 'is_closed'>

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'same-origin',
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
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
  delete: (path: string) => request<void>('DELETE', path),
}
