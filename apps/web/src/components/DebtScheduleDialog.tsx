import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FileUp } from 'lucide-react'
import { useRef, useState } from 'react'
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, type ChartConfig } from '@/components/ui/chart'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { api, type Debt, type ScheduleColumns, type ScheduleEntry, type ScheduleImportResult, type SchedulePreview } from '../api'
import { formatDate, formatMoney, formatMoneyCompact, formatMonth } from '../format'
import { TooltipBox, TooltipRow } from './ChartTooltip'
import { ConfirmDialog } from './ConfirmDialog'
import { ErrorAlert } from './ErrorAlert'
import { ScheduleColumnsStep } from './ScheduleColumnsStep'

/** View a debt's repayment schedule from the bank, or paste / upload a new one. */
export function DebtScheduleDialog({ debt, onClose }: { debt: Debt; onClose: () => void }) {
  const { t } = useTranslation()
  const [replacing, setReplacing] = useState(debt.schedule_rows === 0)
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[95vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>{t('debts.schedule.title', { name: debt.name })}</DialogTitle>
          <DialogDescription>{t('debts.schedule.description')}</DialogDescription>
        </DialogHeader>
        {replacing ? (
          <ScheduleImport debt={debt} onDone={onClose} onCancel={debt.schedule_rows ? () => setReplacing(false) : onClose} />
        ) : (
          <ScheduleView debt={debt} onReplace={() => setReplacing(true)} onClose={onClose} />
        )}
      </DialogContent>
    </Dialog>
  )
}

function invalidate(qc: ReturnType<typeof useQueryClient>) {
  void qc.invalidateQueries({ queryKey: ['debts'] })
}

/** Paste or upload the schedule, then say which column is what (pre-filled with a guess). */
function ScheduleImport({ debt, onDone, onCancel }: { debt: Debt; onDone: () => void; onCancel: () => void }) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const [text, setText] = useState('')
  const [table, setTable] = useState<SchedulePreview | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const preview = useMutation({
    mutationFn: () => api.post<SchedulePreview>(`/debts/${debt.id}/schedule/preview`, { text }),
    onSuccess: setTable,
  })
  const upload = useMutation({
    mutationFn: (columns: ScheduleColumns) =>
      api.post<ScheduleImportResult>(`/debts/${debt.id}/schedule`, { text, columns }),
    onSuccess: (r) => {
      invalidate(qc)
      toast.success(t('debts.schedule.imported', {
        count: r.rows,
        balance: formatMoney(r.debt.current_balance_cents),
        end: formatMonth(r.last_due.slice(0, 7)),
      }))
      onDone()
    },
  })
  if (table) {
    return (
      <div className="min-w-0 space-y-4">
        <ErrorAlert error={upload.error} />
        <ScheduleColumnsStep preview={table} pending={upload.isPending}
          onBack={() => { setTable(null); upload.reset() }} onImport={(columns) => upload.mutate(columns)} />
      </div>
    )
  }
  return (
    <form onSubmit={(e) => { e.preventDefault(); preview.mutate() }} className="min-w-0 space-y-4">
      <ErrorAlert error={preview.error} />
      <Field>
        <FieldLabel htmlFor="schedule-text">{t('debts.schedule.paste')}</FieldLabel>
        <Textarea id="schedule-text" required rows={8} className="max-h-72 font-mono text-xs" value={text}
          placeholder={'Datums\tSākuma atlikums\tPamatsummas maksājums\tProcentu maksājums\tKopā\n06.01.2027\t120 000.00\t400.00\t350.00\t750.00'}
          onChange={(e) => setText(e.target.value)} />
        <FieldDescription>{t('debts.schedule.pasteHint')}</FieldDescription>
      </Field>
      <input ref={fileRef} type="file" accept=".txt,.csv,.tsv,text/plain" className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) void f.text().then(setText); e.target.value = '' }} />
      <DialogFooter>
        <Button type="button" variant="outline" className="sm:mr-auto" onClick={() => fileRef.current?.click()}>
          <FileUp /> {t('debts.schedule.chooseFile')}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>{t('common.cancel')}</Button>
        <Button type="submit" disabled={!text.trim() || preview.isPending}>{t('debts.schedule.next')}</Button>
      </DialogFooter>
    </form>
  )
}

function ScheduleView({ debt, onReplace, onClose }: { debt: Debt; onReplace: () => void; onClose: () => void }) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const entries = useQuery({
    queryKey: ['debts', debt.id, 'schedule'],
    queryFn: () => api.get<ScheduleEntry[]>(`/debts/${debt.id}/schedule`),
  })
  const remove = useMutation({
    mutationFn: () => api.delete(`/debts/${debt.id}/schedule`),
    onSuccess: () => { invalidate(qc); onClose() },
  })
  const [today] = useState(() => new Date().toISOString().slice(0, 10))
  const rows = entries.data ?? []
  const upcoming = rows.filter((e) => e.due_on >= today)
  const hasFees = upcoming.some((e) => e.fee_cents !== 0)
  return (
    <div className="min-w-0 space-y-4">
      <ErrorAlert error={entries.error ?? remove.error} />
      <p className="text-muted-foreground text-sm">
        {t('debts.schedule.summary', {
          count: upcoming.length,
          end: debt.schedule_end ? formatMonth(debt.schedule_end.slice(0, 7)) : '',
          interest: formatMoney(upcoming.reduce((s, e) => s + e.interest_cents, 0)),
        })}
      </p>
      {upcoming.length > 0 && <ScheduleChart entries={upcoming} />}
      <div className="max-h-80 overflow-auto rounded-md border">
        <Table>
          <TableHeader className="bg-background sticky top-0">
            <TableRow>
              <TableHead>{t('debts.schedule.date')}</TableHead>
              <TableHead className="text-right">{t('debts.schedule.balance')}</TableHead>
              <TableHead className="text-right">{t('debts.schedule.principal')}</TableHead>
              <TableHead className="text-right">{t('debts.schedule.interest')}</TableHead>
              {hasFees && <TableHead className="text-right">{t('debts.schedule.fees')}</TableHead>}
              <TableHead className="text-right">{t('debts.schedule.total')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {upcoming.map((e) => (
              <TableRow key={e.due_on}>
                <TableCell>{formatDate(e.due_on)}</TableCell>
                <TableCell className="text-right tabular-nums">{formatMoney(e.opening_balance_cents)}</TableCell>
                <TableCell className="text-right tabular-nums">{formatMoney(e.principal_cents)}</TableCell>
                <TableCell className="text-right tabular-nums">{formatMoney(e.interest_cents)}</TableCell>
                {hasFees && <TableCell className="text-right tabular-nums">{formatMoney(e.fee_cents)}</TableCell>}
                <TableCell className="text-right font-medium tabular-nums">
                  {formatMoney(e.principal_cents + e.interest_cents + e.fee_cents)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <DialogFooter>
        <ConfirmDialog
          trigger={<Button type="button" variant="ghost" className="text-destructive sm:mr-auto">{t('common.delete')}</Button>}
          title={t('debts.schedule.deleteTitle')}
          description={t('debts.schedule.deleteHint')}
          onConfirm={() => remove.mutate()} />
        <Button type="button" variant="outline" onClick={onReplace}>{t('debts.schedule.replace')}</Button>
        <Button type="button" onClick={onClose}>{t('common.close')}</Button>
      </DialogFooter>
    </div>
  )
}

/** Principal vs interest per year of the bank's schedule (stacked: together they are the payments). */
function ScheduleChart({ entries }: { entries: ScheduleEntry[] }) {
  const { t } = useTranslation()
  const config = {
    principal: { label: t('debts.schedule.principal'), color: 'var(--series-1)' },
    interest: { label: t('debts.schedule.interest'), color: 'var(--series-2)' },
  } satisfies ChartConfig
  const years = new Map<string, { year: string; principal: number; interest: number }>()
  for (const e of entries) {
    const year = e.due_on.slice(0, 4)
    const row = years.get(year) ?? { year, principal: 0, interest: 0 }
    row.principal += e.principal_cents / 100
    row.interest += e.interest_cents / 100
    years.set(year, row)
  }
  const data = [...years.values()]
  return (
    <div className="space-y-1">
      <h3 className="text-sm font-medium">{t('debts.schedule.chartTitle')}</h3>
      <ChartContainer config={config} className="aspect-auto h-56 w-full">
        <BarChart data={data} margin={{ left: 0, right: 8, top: 8 }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="year" tickLine={false} axisLine={false} tickMargin={8} minTickGap={16} />
          <YAxis tickLine={false} axisLine={false} width={72} tickFormatter={(v: number) => formatMoneyCompact(v * 100)} />
          <ChartTooltip
            cursor={{ fill: 'var(--muted)', opacity: 0.5 }}
            content={({ active, payload, label }) => {
              const row = payload?.[0]?.payload as (typeof data)[number] | undefined
              if (!active || !row) return null
              const total = row.principal + row.interest
              return (
                <TooltipBox title={String(label)}>
                  <TooltipRow color="var(--color-principal)" name={config.principal.label} value={formatMoney(row.principal * 100)} />
                  <TooltipRow color="var(--color-interest)" name={config.interest.label}
                    value={`${formatMoney(row.interest * 100)} · ${Math.round((row.interest / total) * 100)}%`} />
                  <TooltipRow name={t('debts.schedule.total')} value={formatMoney(total * 100)} />
                </TooltipBox>
              )
            }}
          />
          <ChartLegend content={<ChartLegendContent />} />
          <Bar dataKey="principal" stackId="pay" fill="var(--color-principal)" stroke="var(--background)" strokeWidth={1} maxBarSize={28} />
          <Bar dataKey="interest" stackId="pay" fill="var(--color-interest)" stroke="var(--background)" strokeWidth={1}
            radius={[4, 4, 0, 0]} maxBarSize={28} />
        </BarChart>
      </ChartContainer>
      <p className="text-muted-foreground text-xs">{t('debts.schedule.chartHint')}</p>
    </div>
  )
}
