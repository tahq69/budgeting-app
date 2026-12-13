import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, FileUp, Undo2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { api, upload, type ImportBatch, type ImportPreview, type ImportResult } from '../api'
import { ErrorAlert, Field } from '../components/Field'
import { formatDate, formatMoney } from '../format'
import { useAccounts } from '../queries'

export function Import() {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const accounts = useAccounts()
  const inputRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [accountId, setAccountId] = useState<number | null>(null)
  const [result, setResult] = useState<ImportResult | null>(null)

  const form = (withAccount: boolean) => {
    const f = new FormData()
    f.append('file', file!)
    if (withAccount && accountId) f.append('account_id', String(accountId))
    return f
  }

  const preview = useMutation({
    mutationFn: (f: File) => {
      const data = new FormData()
      data.append('file', f)
      return upload<ImportPreview>('/imports/preview', data)
    },
    onSuccess: (p) => setAccountId(p.suggested_account_id),
  })

  const run = useMutation({
    mutationFn: () => upload<ImportResult>('/imports', form(true)),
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
      <h1 className="text-2xl font-bold">{t('import.title')}</h1>

      <section className="card bg-base-100 shadow">
        <div className="card-body">
          <p className="text-base-content/70 text-sm">{t('import.hint')}</p>
          <label
            className="border-base-300 hover:border-primary flex cursor-pointer flex-col items-center gap-2 rounded-box border-2 border-dashed p-6 text-center"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault()
              pick(e.dataTransfer.files[0] ?? null)
            }}
          >
            <FileUp className="text-base-content/50" />
            <span>{file ? file.name : t('import.choose')}</span>
            <input ref={inputRef} type="file" accept=".csv,text/csv" className="hidden"
              onChange={(e) => pick(e.target.files?.[0] ?? null)} />
          </label>

          {preview.isPending && <span className="loading loading-dots" />}
          <ErrorAlert error={preview.error ?? run.error} />

          {p && file && (
            <div className="space-y-3">
              <div className="stats stats-vertical sm:stats-horizontal bg-base-200 w-full">
                <div className="stat">
                  <div className="stat-title">{t('import.bank')}</div>
                  <div className="stat-value text-lg">{p.institution}</div>
                  <div className="stat-desc">{p.account_identifier}</div>
                </div>
                <div className="stat">
                  <div className="stat-title">{t('import.period')}</div>
                  <div className="stat-value text-lg">
                    {p.period_start && p.period_end
                      ? `${formatDate(p.period_start)} – ${formatDate(p.period_end)}` : '—'}
                  </div>
                </div>
                <div className="stat">
                  <div className="stat-title">{t('import.rows')}</div>
                  <div className="stat-value text-lg">{p.rows}</div>
                  {p.rows_new !== null && (
                    <div className="stat-desc">{t('import.new', { count: p.rows_new })}</div>
                  )}
                </div>
              </div>
              <Field label={t('import.account')}>
                <select className="select w-full" value={accountId ?? ''}
                  onChange={(e) => setAccountId(e.target.value ? Number(e.target.value) : null)}>
                  <option value="">{t('import.pickAccount')}</option>
                  {activeAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              </Field>
              {activeAccounts.length === 0 && (
                <div className="alert alert-warning alert-soft">
                  <span>{t('import.noAccounts')} <Link className="link" to="/accounts">{t('nav.accounts')}</Link></span>
                </div>
              )}
              <button className="btn btn-primary" disabled={!accountId || run.isPending}
                onClick={() => run.mutate()}>
                {run.isPending && <span className="loading loading-spinner loading-sm" />}
                {t('import.run')}
              </button>
            </div>
          )}
        </div>
      </section>

      {result && <ResultCard result={result} />}
      <History />
    </div>
  )
}

function ResultCard({ result: r }: { result: ImportResult }) {
  const { t } = useTranslation()
  const reconciled = r.statement_closing_cents === null || r.statement_closing_cents === r.account_balance_cents
  return (
    <section className="card bg-base-100 shadow">
      <div className="card-body gap-3">
        <h2 className="card-title"><CheckCircle2 className="text-success" /> {t('import.done')}</h2>
        <ul className="space-y-1 text-sm">
          <li>{t('import.r.imported', { count: r.rows_imported })}</li>
          {r.rows_duplicate > 0 && <li>{t('import.r.duplicates', { count: r.rows_duplicate })}</li>}
          {r.rows_ignored > 0 && <li>{t('import.r.ignored', { count: r.rows_ignored })}</li>}
          <li>{t('import.r.categorized', { count: r.categorized })}</li>
          {r.transfers_matched > 0 && <li>{t('import.r.matched', { count: r.transfers_matched })}</li>}
          {r.transfers_by_rule > 0 && <li>{t('import.r.byRule', { count: r.transfers_by_rule })}</li>}
          {r.debt_payments_linked > 0 && <li>{t('import.r.debts', { count: r.debt_payments_linked })}</li>}
        </ul>
        {r.statement_closing_cents !== null && (
          <div className={`alert alert-soft ${reconciled ? 'alert-success' : 'alert-warning'}`}>
            {reconciled
              ? t('import.r.reconciled', { amount: formatMoney(r.account_balance_cents) })
              : t('import.r.mismatch', {
                  statement: formatMoney(r.statement_closing_cents),
                  app: formatMoney(r.account_balance_cents),
                })}
          </div>
        )}
        {r.unknown_loans.length > 0 && (
          <div className="alert alert-info alert-soft">
            <span>
              {t('import.r.unknownLoans', { refs: r.unknown_loans.join(', ') })}{' '}
              <Link className="link" to="/debts">{t('nav.debts')}</Link>
            </span>
          </div>
        )}
        {r.uncategorized > 0 && (
          <Link className="btn btn-outline btn-sm self-start" to="/transactions?uncategorized=1">
            {t('import.r.review', { count: r.uncategorized })}
          </Link>
        )}
      </div>
    </section>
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
    <section className="card bg-base-100 shadow">
      <div className="card-body">
        <h2 className="card-title">{t('import.history')}</h2>
        <div className="overflow-x-auto">
          <table className="table table-sm">
            <tbody>
              {batches.data.map((b) => (
                <tr key={b.id}>
                  <td className="whitespace-nowrap">{formatDate(b.created_at)}</td>
                  <td>
                    <div className="max-w-56 truncate">{b.filename}</div>
                    <div className="text-base-content/60 text-xs">
                      {accounts.data?.find((a) => a.id === b.account_id)?.name}
                    </div>
                  </td>
                  <td className="text-right">{t('import.added', { count: b.rows_imported })}</td>
                  <td className="text-right">
                    <button className="btn btn-ghost btn-xs" disabled={undo.isPending}
                      onClick={() => { if (window.confirm(t('import.undoConfirm'))) undo.mutate(b.id) }}>
                      <Undo2 size={14} /> {t('import.undo')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  )
}
