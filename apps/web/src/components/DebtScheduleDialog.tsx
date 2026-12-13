import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FileUp } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { api, type Debt, type ScheduleEntry, type ScheduleImportResult } from '../api'
import { formatDate, formatMoney, formatMonth } from '../format'
import { ConfirmDialog } from './ConfirmDialog'
import { ErrorAlert } from './ErrorAlert'

/** View a debt's repayment schedule from the bank, or paste / upload a new one. */
export function DebtScheduleDialog({ debt, onClose }: { debt: Debt; onClose: () => void }) {
  const { t } = useTranslation()
  const [replacing, setReplacing] = useState(debt.schedule_rows === 0)
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl">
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

function ScheduleImport({ debt, onDone, onCancel }: { debt: Debt; onDone: () => void; onCancel: () => void }) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const [text, setText] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const upload = useMutation({
    mutationFn: () => api.post<ScheduleImportResult>(`/debts/${debt.id}/schedule`, { text }),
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
  return (
    <form onSubmit={(e) => { e.preventDefault(); upload.mutate() }} className="space-y-4">
      <ErrorAlert error={upload.error} />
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
        <Button type="submit" disabled={!text.trim() || upload.isPending}>{t('debts.schedule.import')}</Button>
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
  return (
    <div className="space-y-4">
      <ErrorAlert error={entries.error ?? remove.error} />
      <p className="text-muted-foreground text-sm">
        {t('debts.schedule.summary', {
          count: upcoming.length,
          end: debt.schedule_end ? formatMonth(debt.schedule_end.slice(0, 7)) : '',
          interest: formatMoney(upcoming.reduce((s, e) => s + e.interest_cents, 0)),
        })}
      </p>
      <div className="max-h-96 overflow-auto rounded-md border">
        <Table>
          <TableHeader className="bg-background sticky top-0">
            <TableRow>
              <TableHead>{t('debts.schedule.date')}</TableHead>
              <TableHead className="text-right">{t('debts.schedule.balance')}</TableHead>
              <TableHead className="text-right">{t('debts.schedule.principal')}</TableHead>
              <TableHead className="text-right">{t('debts.schedule.interest')}</TableHead>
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
                <TableCell className="text-right font-medium tabular-nums">{formatMoney(e.principal_cents + e.interest_cents)}</TableCell>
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
