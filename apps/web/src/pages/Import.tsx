import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, FileUp, Info, Undo2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldLabel } from '@/components/ui/field'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Spinner } from '@/components/ui/spinner'
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { api, upload, type ImportBatch, type ImportPreview, type ImportResult } from '../api'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { ErrorAlert } from '../components/ErrorAlert'
import { PageHeader } from '../components/PageHeader'
import { formatDate, formatMoney } from '../format'
import { useAccounts } from '../queries'

export function Import() {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const accounts = useAccounts()
  const inputRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [dragging, setDragging] = useState(false)
  const [accountId, setAccountId] = useState<number | null>(null)
  const [result, setResult] = useState<ImportResult | null>(null)

  const preview = useMutation({
    mutationFn: (f: File) => {
      const data = new FormData()
      data.append('file', f)
      return upload<ImportPreview>('/imports/preview', data)
    },
    onSuccess: (p) => setAccountId(p.suggested_account_id),
  })

  const run = useMutation({
    mutationFn: () => {
      const data = new FormData()
      data.append('file', file!)
      data.append('account_id', String(accountId))
      return upload<ImportResult>('/imports', data)
    },
    onSuccess: (r) => {
      setResult(r)
      setFile(null)
      preview.reset()
      if (inputRef.current) inputRef.current.value = ''
      void qc.invalidateQueries()
    },
  })

  const pick = (f: File | null) => {
    setFile(f)
    setResult(null)
    run.reset()
    if (f) preview.mutate(f)
  }

  const p = preview.data
  const activeAccounts = (accounts.data ?? []).filter((a) => !a.is_archived)

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader title={t('import.title')} description={t('import.hint')} />

      <Card>
        <CardContent className="space-y-4">
          <label
            className={cn(
              'hover:border-primary flex cursor-pointer flex-col items-center gap-2 rounded-lg border-2 border-dashed p-8 text-center transition-colors',
              dragging && 'border-primary bg-muted',
            )}
            onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault()
              setDragging(false)
              pick(e.dataTransfer.files[0] ?? null)
            }}
          >
            <FileUp className="text-muted-foreground" />
            <span className="text-sm">{file ? file.name : t('import.choose')}</span>
            <input ref={inputRef} type="file" accept=".csv,text/csv,.xls,application/vnd.ms-excel" className="hidden"
              onChange={(e) => pick(e.target.files?.[0] ?? null)} />
          </label>

          {preview.isPending && <Spinner />}
          <ErrorAlert error={preview.error ?? run.error} />

          {p && file && (
            <div className="space-y-4">
              <div className="grid gap-4 rounded-lg border p-4 sm:grid-cols-3">
                <Fact label={t('import.bank')} value={p.institution} hint={p.account_identifier} />
                <Fact label={t('import.period')}
                  value={p.period_start && p.period_end ? `${formatDate(p.period_start)} – ${formatDate(p.period_end)}` : '—'} />
                <Fact label={t('import.rows')} value={String(p.rows)}
                  hint={p.rows_new !== null ? t('import.new', { count: p.rows_new }) : null} />
              </div>
              <Field>
                <FieldLabel htmlFor="imp-account">{t('import.account')}</FieldLabel>
                <NativeSelect id="imp-account" className="w-full" value={accountId ?? ''}
                  onChange={(e) => setAccountId(e.target.value ? Number(e.target.value) : null)}>
                  <NativeSelectOption value="">{t('import.pickAccount')}</NativeSelectOption>
                  {activeAccounts.map((a) => <NativeSelectOption key={a.id} value={a.id}>{a.name}</NativeSelectOption>)}
                </NativeSelect>
              </Field>
              {activeAccounts.length === 0 && (
                <Alert>
                  <Info />
                  <AlertDescription>
                    <span>{t('import.noAccounts')} <Link className="underline" to="/accounts">{t('nav.accounts')}</Link></span>
                  </AlertDescription>
                </Alert>
              )}
              <Button disabled={!accountId || run.isPending} onClick={() => run.mutate()}>
                {run.isPending && <Spinner />} {t('import.run')}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {result && <ResultCard result={result} />}
      <History />
    </div>
  )
}

function Fact({ label, value, hint }: { label: string; value: string; hint?: string | null }) {
  return (
    <div>
      <div className="text-muted-foreground text-xs">{label}</div>
      <div className="font-semibold">{value}</div>
      {hint && <div className="text-muted-foreground text-xs">{hint}</div>}
    </div>
  )
}

function ResultCard({ result: r }: { result: ImportResult }) {
  const { t } = useTranslation()
  const reconciled = r.statement_closing_cents === null || r.statement_closing_cents === r.account_balance_cents
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><CheckCircle2 className="text-positive size-5" /> {t('import.done')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <ul className="list-disc space-y-1 pl-5 text-sm">
          <li>{t('import.r.imported', { count: r.rows_imported })}</li>
          {r.rows_duplicate > 0 && <li>{t('import.r.duplicates', { count: r.rows_duplicate })}</li>}
          {r.rows_ignored > 0 && <li>{t('import.r.ignored', { count: r.rows_ignored })}</li>}
          <li>{t('import.r.categorized', { count: r.categorized })}</li>
          {r.transfers_matched > 0 && <li>{t('import.r.matched', { count: r.transfers_matched })}</li>}
          {r.transfers_by_rule > 0 && <li>{t('import.r.byRule', { count: r.transfers_by_rule })}</li>}
          {r.debt_payments_linked > 0 && <li>{t('import.r.debts', { count: r.debt_payments_linked })}</li>}
        </ul>
        {r.statement_closing_cents !== null && (
          <Alert variant={reconciled ? 'default' : 'destructive'}>
            {reconciled ? <CheckCircle2 /> : <Info />}
            <AlertDescription>
              {reconciled
                ? t('import.r.reconciled', { amount: formatMoney(r.account_balance_cents) })
                : t('import.r.mismatch', { statement: formatMoney(r.statement_closing_cents), app: formatMoney(r.account_balance_cents) })}
            </AlertDescription>
          </Alert>
        )}
        {r.unknown_loans.length > 0 && (
          <Alert>
            <Info />
            <AlertDescription>
              <span>
                {t('import.r.unknownLoans', { refs: r.unknown_loans.join(', ') })}{' '}
                <Link className="underline" to="/debts">{t('nav.debts')}</Link>
              </span>
            </AlertDescription>
          </Alert>
        )}
      </CardContent>
      {r.uncategorized > 0 && (
        <CardFooter>
          <Button asChild variant="outline" size="sm">
            <Link to="/transactions?uncategorized=1">{t('import.r.review', { count: r.uncategorized })}</Link>
          </Button>
        </CardFooter>
      )}
    </Card>
  )
}

function History() {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const accounts = useAccounts()
  const batches = useQuery({ queryKey: ['imports'], queryFn: () => api.get<ImportBatch[]>('/imports') })
  const undo = useMutation({
    mutationFn: (id: number) => api.delete(`/imports/${id}`),
    onSuccess: () => void qc.invalidateQueries(),
  })
  if (!batches.data?.length) return null
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('import.history')}</CardTitle>
        <CardDescription>{t('import.historyHint')}</CardDescription>
      </CardHeader>
      <CardContent>
        <Table>
          <TableBody>
            {batches.data.map((b) => (
              <TableRow key={b.id}>
                <TableCell className="whitespace-nowrap">{formatDate(b.created_at)}</TableCell>
                <TableCell>
                  <div className="max-w-56 truncate">{b.filename}</div>
                  <div className="text-muted-foreground text-xs">{accounts.data?.find((a) => a.id === b.account_id)?.name}</div>
                </TableCell>
                <TableCell className="text-right">{t('import.added', { count: b.rows_imported })}</TableCell>
                <TableCell className="text-right">
                  <ConfirmDialog
                    trigger={<Button variant="ghost" size="sm" disabled={undo.isPending}><Undo2 /> {t('import.undo')}</Button>}
                    title={t('import.undoConfirm')}
                    confirmLabel={t('import.undo')}
                    onConfirm={() => undo.mutate(b.id)} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}
