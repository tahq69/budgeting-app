import { useQuery } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  type ChartConfig,
} from '@/components/ui/chart'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api, type SavingsReport } from '../api'
import { ErrorAlert } from '../components/ErrorAlert'
import { PageHeader } from '../components/PageHeader'
import { dateFormatter, formatMoney } from '../format'

/** Pots get categorical colours in a fixed order (by account), never re-cycled. */
const SERIES = 8
const potColor = (index: number) => `var(--series-${(index % SERIES) + 1})`

function percent(part: number, whole: number): number | null {
  return whole > 0 ? (part / whole) * 100 : null
}

function formatPercent(value: number | null): string {
  return value === null ? '—' : `${value.toFixed(value < 10 ? 1 : 0)}%`
}

export function Savings() {
  const { t } = useTranslation()
  const [thisYear] = useState(() => new Date().getFullYear())
  const [year, setYear] = useState(thisYear)
  const report = useQuery({
    queryKey: ['savings', 'year', year],
    queryFn: () => api.get<SavingsReport>(`/reports/savings/year?year=${year}`),
  })
  const r = report.data
  const monthLabel = (m: string) => dateFormatter('monthShort', { month: 'short' }).format(new Date(`${m}-01T00:00`))

  const rateConfig = { rate: { label: t('savings.rate'), color: 'var(--series-1)' } } satisfies ChartConfig
  const rateData = (r?.months ?? []).map((m) => ({
    month: monthLabel(m.month),
    rate: percent(m.deposited_cents, m.income_cents),
    deposited: m.deposited_cents,
    income: m.income_cents,
  }))

  const pots = r?.pots ?? []
  const potConfig: ChartConfig = Object.fromEntries(
    pots.map((p, i) => [`pot${p.account_id}`, { label: p.name, color: potColor(i) }]),
  )
  const potData = (r?.months ?? []).map((m) => ({
    month: monthLabel(m.month),
    ...Object.fromEntries(pots.map((p) => [`pot${p.account_id}`, (m.by_pot[p.account_id] ?? 0) / 100])),
  }))

  return (
    <div className="space-y-6">
      <PageHeader title={t('savings.title')} description={t('savings.description')}>
        <NativeSelect value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label={t('savings.year')}>
          {[0, 1, 2, 3].map((d) => (
            <NativeSelectOption key={d} value={thisYear - d}>{thisYear - d}</NativeSelectOption>
          ))}
        </NativeSelect>
      </PageHeader>
      <ErrorAlert error={report.error} />

      {r && pots.length === 0 && (
        <Card>
          <CardContent className="text-muted-foreground text-sm">
            {t('dashboard.noSavings')} <Link className="underline" to="/accounts">{t('nav.accounts')}</Link>
          </CardContent>
        </Card>
      )}

      {r && pots.length > 0 && (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <Stat label={t('savings.deposited', { year })} value={formatMoney(r.deposited_cents)} />
            <Stat label={t('savings.rateOfIncome')} value={formatPercent(percent(r.deposited_cents, r.income_cents))}
              hint={t('savings.ofIncome', { amount: formatMoney(r.income_cents) })} />
            <Stat label={t('savings.withdrawn')} value={formatMoney(r.withdrawn_cents)} />
          </div>

          <Card>
            <CardHeader>
              <CardTitle>{t('savings.rateTitle')}</CardTitle>
              <CardDescription>{t('savings.rateHint')}</CardDescription>
            </CardHeader>
            <CardContent>
              <ChartContainer config={rateConfig} className="aspect-auto h-56 w-full">
                <BarChart data={rateData} margin={{ left: 0, right: 8 }}>
                  <CartesianGrid vertical={false} />
                  <XAxis dataKey="month" tickLine={false} axisLine={false} tickMargin={8} />
                  <YAxis tickLine={false} axisLine={false} width={44} tickFormatter={(v: number) => `${v}%`} />
                  <ChartTooltip
                    cursor={{ fill: 'var(--muted)', opacity: 0.5 }}
                    content={({ active, payload, label }) => {
                      const row = payload?.[0]?.payload as (typeof rateData)[number] | undefined
                      if (!active || !row) return null
                      return (
                        <TooltipBox title={String(label)}>
                          <TooltipRow color="var(--color-rate)" name={t('savings.rate')} value={formatPercent(row.rate)} />
                          <TooltipRow name={t('savings.saved')} value={formatMoney(row.deposited)} />
                          <TooltipRow name={t('dashboard.income')} value={formatMoney(row.income)} />
                        </TooltipBox>
                      )
                    }}
                  />
                  <Bar dataKey="rate" fill="var(--color-rate)" radius={[4, 4, 0, 0]} maxBarSize={36} />
                </BarChart>
              </ChartContainer>
            </CardContent>
          </Card>

          <div className="grid gap-4 xl:grid-cols-[2fr_1fr]">
            <Card>
              <CardHeader>
                <CardTitle>{t('savings.byMonthTitle')}</CardTitle>
                <CardDescription>{t('savings.byMonthHint')}</CardDescription>
              </CardHeader>
              <CardContent>
                <ChartContainer config={potConfig} className="aspect-auto h-64 w-full">
                  <BarChart data={potData} margin={{ left: 0, right: 8 }}>
                    <CartesianGrid vertical={false} />
                    <XAxis dataKey="month" tickLine={false} axisLine={false} tickMargin={8} />
                    <YAxis tickLine={false} axisLine={false} width={56}
                      tickFormatter={(v: number) => formatMoney(v * 100).replace(/[,.]00/, '')} />
                    <ChartTooltip
                      cursor={{ fill: 'var(--muted)', opacity: 0.5 }}
                      content={({ active, payload, label }) => {
                        if (!active || !payload?.length) return null
                        const rows = payload.filter((p) => Number(p.value) > 0)
                        const total = rows.reduce((s, p) => s + Number(p.value), 0)
                        return (
                          <TooltipBox title={String(label)}>
                            {rows.map((p) => (
                              <TooltipRow key={String(p.dataKey)} color={`var(--color-${String(p.dataKey)})`}
                                name={String(potConfig[String(p.dataKey)]?.label ?? '')} value={formatMoney(Number(p.value) * 100)} />
                            ))}
                            {rows.length !== 1 && <TooltipRow name={t('dashboard.total')} value={formatMoney(total * 100)} />}
                          </TooltipBox>
                        )
                      }}
                    />
                    {pots.length > 1 && <ChartLegend content={<ChartLegendContent />} />}
                    {pots.map((p, i) => (
                      <Bar key={p.account_id} dataKey={`pot${p.account_id}`} stackId="pots"
                        fill={`var(--color-pot${p.account_id})`} stroke="var(--card)" strokeWidth={2}
                        radius={i === pots.length - 1 ? [4, 4, 0, 0] : 0} maxBarSize={36} />
                    ))}
                  </BarChart>
                </ChartContainer>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>{t('savings.whereTitle')}</CardTitle>
                <CardDescription>{t('savings.whereHint', { year })}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {pots.map((p, i) => {
                  const share = percent(p.deposited_cents, r.deposited_cents)
                  return (
                    <div key={p.account_id} className="space-y-1 text-sm">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="flex items-center gap-2">
                          <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: potColor(i) }} />
                          <Link to={`/transactions?account=${p.account_id}&month=all`} className="hover:underline">{p.name}</Link>
                        </span>
                        <span className="font-medium tabular-nums">{formatMoney(p.deposited_cents)}</span>
                      </div>
                      <div className="bg-muted h-2 overflow-hidden rounded-full">
                        <div className="h-full rounded-full" style={{ width: `${share ?? 0}%`, background: potColor(i) }} />
                      </div>
                      <div className="text-muted-foreground flex justify-between text-xs">
                        <span>{t('savings.share', { value: formatPercent(share) })}</span>
                        <span>{t('savings.balance', { amount: formatMoney(p.balance_cents) })}</span>
                      </div>
                    </div>
                  )
                })}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader><CardTitle>{t('savings.tableTitle')}</CardTitle></CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('dashboard.month')}</TableHead>
                    <TableHead className="text-right">{t('dashboard.income')}</TableHead>
                    <TableHead className="text-right">{t('savings.saved')}</TableHead>
                    <TableHead className="text-right">{t('savings.rate')}</TableHead>
                    <TableHead className="text-right">{t('savings.withdrawnShort')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {r.months.filter((m) => m.income_cents || m.deposited_cents || m.withdrawn_cents).map((m) => (
                    <TableRow key={m.month}>
                      <TableCell>{dateFormatter('monthLong', { month: 'long' }).format(new Date(`${m.month}-01T00:00`))}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatMoney(m.income_cents)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatMoney(m.deposited_cents)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatPercent(percent(m.deposited_cents, m.income_cents))}</TableCell>
                      <TableCell className="text-muted-foreground text-right tabular-nums">
                        {m.withdrawn_cents ? formatMoney(m.withdrawn_cents) : ''}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  )
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card className="gap-1 py-4">
      <CardHeader className="px-4">
        <CardDescription>{label}</CardDescription>
        <CardTitle className="text-2xl tabular-nums">{value}</CardTitle>
        {hint && <CardDescription className="text-xs">{hint}</CardDescription>}
      </CardHeader>
    </Card>
  )
}

function TooltipBox({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="border-border/50 bg-background grid min-w-36 gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs shadow-xl">
      <div className="font-medium">{title}</div>
      {children}
    </div>
  )
}

function TooltipRow({ name, value, color }: { name: string; value: string; color?: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className="size-2.5 shrink-0 rounded-[2px]" style={{ background: color ?? 'transparent' }} />
      <span className="text-muted-foreground flex-1">{name}</span>
      <span className="text-foreground font-mono font-medium tabular-nums">{value}</span>
    </div>
  )
}
