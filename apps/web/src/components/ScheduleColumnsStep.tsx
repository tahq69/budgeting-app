import { TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { DialogFooter } from '@/components/ui/dialog'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import type { ScheduleColumns, SchedulePreview } from '../api'
import { formatDate, formatMoney, parseMoney } from '../format'

const ROLES = ['ignore', 'balance', 'principal', 'interest', 'fee', 'total'] as const
type Role = (typeof ROLES)[number]
const SINGLE = ['balance', 'principal', 'interest', 'total'] as const

function roleOf(columns: ScheduleColumns, index: number): Role {
  if (columns.fees.includes(index)) return 'fee'
  return SINGLE.find((role) => columns[role] === index) ?? 'ignore'
}

/** Give column `index` a role; a column that had that (single) role before loses it. */
function withRole(columns: ScheduleColumns, index: number, role: Role): ScheduleColumns {
  const next: ScheduleColumns = { ...columns, fees: columns.fees.filter((c) => c !== index) }
  for (const r of SINGLE) if (next[r] === index) next[r] = null
  if (role === 'fee') next.fees = [...next.fees, index].sort((a, b) => a - b)
  else if (role !== 'ignore') next[role] = index
  return next
}

/** One schedule row as the chosen columns read it (the same arithmetic as the server). */
function readRow(cells: string[], columns: ScheduleColumns) {
  const cents = (index: number | null) => (index === null ? 0 : (parseMoney(cells[index] ?? '') ?? NaN))
  const interest = cents(columns.interest)
  const fees = columns.fees.reduce((s, c) => s + cents(c), 0)
  const total = columns.total === null ? null : cents(columns.total)
  const principal = columns.principal !== null ? cents(columns.principal) : (total ?? 0) - interest - fees
  const sum = principal + interest + fees
  return {
    principal,
    interest,
    fees,
    unreadable: [principal, interest, fees, total ?? 0].some(Number.isNaN),
    skipped: sum === 0,
    // the total column does not match its parts: usually a wrong column choice
    mismatch: total !== null && columns.principal !== null && Math.abs(total - sum) > 1,
  }
}

/** Second step of a schedule import: say which column holds what, check the result, import. */
export function ScheduleColumnsStep({ preview, pending, onBack, onImport }: {
  preview: SchedulePreview
  pending: boolean
  onBack: () => void
  onImport: (columns: ScheduleColumns) => void
}) {
  const { t } = useTranslation()
  const [columns, setColumns] = useState<ScheduleColumns>(preview.guess)
  const read = preview.rows.map((r) => ({ ...r, ...readRow(r.cells, columns) }))
  const used = read.filter((r) => !r.skipped && !r.unreadable)
  const unreadable = read.filter((r) => r.unreadable).length
  const mismatches = read.filter((r) => r.mismatch).length
  const noPrincipal = columns.principal === null && columns.total === null
  const sum = (key: 'principal' | 'interest' | 'fees') => used.reduce((s, r) => s + r[key], 0)
  const indexes = Array.from({ length: preview.width }, (_, i) => i)

  return (
    <div className="min-w-0 space-y-4">
      <p className="text-muted-foreground text-sm">{t('debts.schedule.columnsHint')}</p>
      <div className="max-h-96 overflow-auto rounded-md border">
        <Table>
          <TableHeader className="bg-background sticky top-0 z-10">
            <TableRow>
              <TableHead className="align-bottom">{t('debts.schedule.date')}</TableHead>
              {indexes.map((i) => (
                <TableHead key={i} className="py-2 text-right">
                  <NativeSelect aria-label={t('debts.schedule.columnLabel', { number: i + 1 })} className="min-w-32 text-xs"
                    value={roleOf(columns, i)} onChange={(e) => setColumns(withRole(columns, i, e.target.value as Role))}>
                    {ROLES.map((role) => (
                      <NativeSelectOption key={role} value={role}>{t(`debts.schedule.roles.${role}`)}</NativeSelectOption>
                    ))}
                  </NativeSelect>
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {read.map((r) => (
              <TableRow key={r.line}
                className={cn(r.skipped && 'text-muted-foreground', (r.mismatch || r.unreadable) && 'bg-warning/15')}
                title={r.skipped ? t('debts.schedule.rowSkipped') : r.mismatch ? t('debts.schedule.rowMismatch') : undefined}>
                <TableCell className="whitespace-nowrap">{formatDate(r.due_on)}</TableCell>
                {indexes.map((i) => (
                  <TableCell key={i} className={cn('text-right whitespace-nowrap tabular-nums',
                    roleOf(columns, i) === 'ignore' && 'text-muted-foreground/60')}>
                    {r.cells[i] ?? ''}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {(noPrincipal || mismatches > 0 || unreadable > 0) && (
        <Alert className="border-warning">
          <TriangleAlert className="text-warning" />
          <AlertDescription className="space-y-1">
            {noPrincipal && <p>{t('debts.schedule.needsPrincipal')}</p>}
            {mismatches > 0 && <p>{t('debts.schedule.mismatches', { count: mismatches })}</p>}
            {unreadable > 0 && <p>{t('debts.schedule.unreadable', { count: unreadable })}</p>}
          </AlertDescription>
        </Alert>
      )}

      {!noPrincipal && used.length > 0 && (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
          <Summary label={t('debts.schedule.rowsToImport')} value={t('debts.schedule.rowsPeriod', {
            count: used.length, from: formatDate(used[0].due_on), to: formatDate(used[used.length - 1].due_on),
          })} />
          <Summary label={t('debts.schedule.principal')} value={formatMoney(sum('principal'))} />
          <Summary label={t('debts.schedule.interest')} value={formatMoney(sum('interest'))} />
          <Summary label={t('debts.schedule.fees')} value={formatMoney(sum('fees'))} />
        </dl>
      )}

      <DialogFooter>
        <Button type="button" variant="ghost" className="sm:mr-auto" onClick={onBack}>{t('debts.schedule.back')}</Button>
        <Button type="button" disabled={noPrincipal || unreadable > 0 || used.length === 0 || pending}
          onClick={() => onImport(columns)}>
          {t('debts.schedule.import')}
        </Button>
      </DialogFooter>
    </div>
  )
}

function Summary({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="font-medium tabular-nums">{value}</dd>
    </div>
  )
}
