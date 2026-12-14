import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Bar, BarChart, CartesianGrid, Line, LineChart, XAxis, YAxis } from 'recharts'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, type ChartConfig } from '@/components/ui/chart'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { api, type PayoffPlan as Plan, type PayoffStrategyResult } from '../api'
import { formatMoney, formatMoneyCompact, formatMonth, formatMonthShort } from '../format'
import { TooltipBox, TooltipRow } from './ChartTooltip'
import { ErrorAlert } from './ErrorAlert'
import { MoneyInput } from './MoneyInput'

type PlanLine = PayoffStrategyResult['strategy']
/** Every simulated plan: the baseline (minimums only, no extra) and the three strategies. */
const LINES: PlanLine[] = ['baseline', 'minimum', 'snowball', 'avalanche']
/** Fixed categorical colours per plan, so a line keeps its colour whatever is chosen. */
const COLOR: Record<PlanLine, string> = {
  baseline: 'var(--series-2)',
  minimum: 'var(--series-4)',
  snowball: 'var(--series-1)',
  avalanche: 'var(--series-3)',
}

/** Months from one "YYYY-MM" to a later one. */
function monthsBetween(from: string, to: string): number {
  const index = (ym: string) => Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7))
  return index(to) - index(from)
}

interface YearRow {
  year: string
  minPaid: number
  minInterest: number
  paid: number
  interest: number
}

/** Sum the monthly payments and interest of two strategies per calendar year (in cents). */
function byYear(startMonth: string, base: PayoffStrategyResult, chosen: PayoffStrategyResult): YearRow[] {
  const rows = new Map<string, YearRow>()
  const add = (r: PayoffStrategyResult, paidKey: 'minPaid' | 'paid', interestKey: 'minInterest' | 'interest') => {
    r.payments.forEach((paid, i) => {
      const year = addMonths(startMonth, i).slice(0, 4)
      const row = rows.get(year) ?? { year, minPaid: 0, minInterest: 0, paid: 0, interest: 0 }
      row[paidKey] += paid
      row[interestKey] += r.interest[i]
      rows.set(year, row)
    })
  }
  add(base, 'minPaid', 'minInterest')
  add(chosen, 'paid', 'interest')
  return [...rows.values()].sort((a, b) => a.year.localeCompare(b.year))
}

function addMonths(ym: string, n: number): string {
  const [y, m] = ym.split('-').map(Number)
  const i = y * 12 + (m - 1) + n
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`
}

/** Saved debt payoff plan with a live preview of other extra amounts and strategies. */
export function PayoffPlan() {
  const saved = useQuery({ queryKey: ['debts', 'plan'], queryFn: () => api.get<Plan>('/debts/plan') })
  if (!saved.data) return <ErrorAlert error={saved.error} />
  if (saved.data.debts.length === 0) return null
  return (
    <PlanEditor key={`${saved.data.extra_cents}-${saved.data.strategy}-${saved.data.extra_debt_id}`} saved={saved.data} />
  )
}

function PlanEditor({ saved }: { saved: Plan }) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const [extra, setExtra] = useState<number | null>(saved.extra_cents)
  const [strategy, setStrategy] = useState(saved.strategy)
  const [target, setTarget] = useState(saved.extra_debt_id)
  const [previewExtra, setPreviewExtra] = useState(saved.extra_cents)
  useEffect(() => {
    if (extra === null || extra < 0) return
    const timer = setTimeout(() => setPreviewExtra(extra), 350)
    return () => clearTimeout(timer)
  }, [extra])

  const unchanged = previewExtra === saved.extra_cents && target === saved.extra_debt_id
  const preview = useQuery({
    queryKey: ['debts', 'plan', previewExtra, target],
    queryFn: () => api.get<Plan>(`/debts/plan?extra_cents=${previewExtra}${target ? `&extra_debt_id=${target}` : ''}`),
    placeholderData: keepPreviousData,
    enabled: !unchanged,
  })
  const plan = unchanged ? saved : (preview.data ?? saved)
  const save = useMutation({
    mutationFn: () => api.put<Plan>('/debts/plan', { extra_cents: extra ?? 0, strategy, extra_debt_id: target }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['debts'] }),
  })
  const dirty = (extra ?? 0) !== saved.extra_cents || strategy !== saved.strategy || target !== saved.extra_debt_id

  const result = (s: PlanLine) => plan.strategies.find((r) => r.strategy === s)!
  const chosen = result(strategy)
  const baseline = result('baseline')
  const label = (s: PlanLine) => t(`debts.plan.strategies.${s}`)
  const doneText = (r: PayoffStrategyResult) => (r.debt_free_month ? formatMonth(r.debt_free_month) : t('debts.plan.never'))
  const minimums = plan.monthly_payment_cents - plan.extra_cents
  /** The chosen plan is the baseline itself: minimums with no extra. */
  const same = strategy === 'minimum' && plan.extra_cents === 0
  /** "8 yr 4 mo earlier" when `done` is before `base` (both "YYYY-MM"), else undefined. */
  const earlier = (done: string | null, base: string | null) => {
    const months = done && base ? monthsBetween(done, base) : 0
    if (months <= 0) return undefined
    const parts = [
      months >= 12 ? t('debts.plan.years', { count: Math.floor(months / 12) }) : '',
      months % 12 ? t('debts.plan.monthsShort', { count: months % 12 }) : '',
    ]
    return t('debts.plan.earlier', { time: parts.filter(Boolean).join(' ') })
  }
  const baseOutcome = Object.fromEntries(baseline.debts.map((o) => [o.debt_id, o.payoff_month]))
  const fasterAll = earlier(chosen.debt_free_month, baseline.debt_free_month)

  const config = Object.fromEntries(LINES.map((s) => [s, { label: label(s), color: COLOR[s] }])) satisfies ChartConfig
  const length = Math.max(...plan.strategies.map((r) => r.balances.length))
  const total = plan.debts.reduce((s, d) => s + d.balance_cents, 0)
  const data = Array.from({ length: length + 1 }, (_, i) => ({
    month: addMonths(plan.start_month, i - 1),
    ...Object.fromEntries(
      plan.strategies.map((r) => [r.strategy, i === 0 ? total / 100 : i <= r.balances.length ? r.balances[i - 1] / 100 : null]),
    ),
  }))
  const names = Object.fromEntries(plan.debts.map((d) => [d.id, d.name]))
  const years = byYear(plan.start_month, baseline, chosen)
  const yearConfig = {
    principal: { label: t('debts.schedule.principal'), color: 'var(--series-1)' },
    interest: { label: t('debts.schedule.interest'), color: 'var(--series-2)' },
  } satisfies ChartConfig
  const yearData = years.map((y) => ({ year: y.year, principal: (y.paid - y.interest) / 100, interest: y.interest / 100, cents: y }))
  const sum = (key: keyof Omit<YearRow, 'year'>) => years.reduce((s, y) => s + y[key], 0)

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('debts.plan.title')}</CardTitle>
        <CardDescription>{t('debts.plan.description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <ErrorAlert error={preview.error ?? save.error} />
        <div className="flex flex-wrap items-start gap-4 [&>[data-slot=field]]:w-full sm:[&>[data-slot=field]]:w-60">
          <Field>
            <FieldLabel htmlFor="plan-extra">{t('debts.plan.extra')}</FieldLabel>
            <MoneyInput id="plan-extra" value={extra} onChange={setExtra} />
            <FieldDescription>{t('debts.plan.extraHint')}</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="plan-strategy">{t('debts.plan.strategy')}</FieldLabel>
            <NativeSelect id="plan-strategy" className="w-full" value={strategy}
              onChange={(e) => setStrategy(e.target.value as Plan['strategy'])}>
              <NativeSelectOption value="minimum">{label('minimum')}</NativeSelectOption>
              <NativeSelectOption value="avalanche">{label('avalanche')}</NativeSelectOption>
              <NativeSelectOption value="snowball">{label('snowball')}</NativeSelectOption>
            </NativeSelect>
            <FieldDescription>{t(`debts.plan.hints.${strategy}`)}</FieldDescription>
          </Field>
          {strategy === 'minimum' && plan.debts.length > 1 && (
            <Field>
              <FieldLabel htmlFor="plan-target">{t('debts.plan.target')}</FieldLabel>
              <NativeSelect id="plan-target" className="w-full" value={target ?? plan.extra_debt_id ?? ''}
                onChange={(e) => setTarget(Number(e.target.value))}>
                {plan.debts.map((d) => (
                  <NativeSelectOption key={d.id} value={d.id}>{d.name}</NativeSelectOption>
                ))}
              </NativeSelect>
              <FieldDescription>{t('debts.plan.targetHint')}</FieldDescription>
            </Field>
          )}
          <Button className="justify-self-start sm:mt-[1.6rem]" disabled={!dirty || extra === null || save.isPending} onClick={() => save.mutate()}>
            {t('debts.plan.save')}
          </Button>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <Stat label={t('debts.plan.debtFree')} value={doneText(chosen)}
            hint={chosen.months
              ? [t('debts.plan.months', { count: chosen.months }), fasterAll].filter(Boolean).join(', ')
              : undefined} />
          <Stat label={t('debts.plan.interest')} value={formatMoney(chosen.total_interest_cents)}
            hint={baseline.months && chosen.total_interest_cents < baseline.total_interest_cents
              ? t('debts.plan.saves', { amount: formatMoney(baseline.total_interest_cents - chosen.total_interest_cents) })
              : undefined} />
          <Stat label={t('debts.plan.monthly')} value={formatMoney(plan.monthly_payment_cents)}
            hint={t('debts.plan.monthlyHint', { minimum: formatMoney(minimums), extra: formatMoney(plan.extra_cents) })} />
        </div>

        <div className="space-y-2">
          <h3 className="text-sm font-medium">{t('debts.plan.chartTitle')}</h3>
          <ChartContainer config={config} className="aspect-auto h-64 w-full">
            <LineChart data={data} margin={{ left: 0, right: 8, top: 8 }}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="month" tickLine={false} axisLine={false} tickMargin={8} minTickGap={24}
                tickFormatter={formatMonthShort} />
              <YAxis tickLine={false} axisLine={false} width={72} tickFormatter={(v: number) => formatMoneyCompact(v * 100)} />
              <ChartTooltip
                cursor={{ stroke: 'var(--border)' }}
                content={({ active, payload, label: month }) => {
                  if (!active || !payload?.length) return null
                  return (
                    <TooltipBox title={formatMonth(String(month))}>
                      {payload.filter((p) => p.value !== null).map((p) => (
                        <TooltipRow key={String(p.dataKey)} color={COLOR[p.dataKey as PlanLine]}
                          name={label(p.dataKey as PlanLine)} value={formatMoney(Number(p.value) * 100)} />
                      ))}
                    </TooltipBox>
                  )
                }}
              />
              <ChartLegend content={<ChartLegendContent />} />
              {LINES.map((s) => (
                <Line key={s} dataKey={s} type="monotone" stroke={COLOR[s]} dot={false} connectNulls={false}
                  strokeWidth={2} strokeDasharray={s === 'baseline' ? '4 4' : undefined}
                  activeDot={{ r: 4, stroke: 'var(--card)', strokeWidth: 2 }} />
              ))}
            </LineChart>
          </ChartContainer>
        </div>

        <div className="space-y-2">
          <h3 className="text-sm font-medium">{t('debts.plan.yearsTitle', { strategy: label(strategy) })}</h3>
          <ChartContainer config={yearConfig} className="aspect-auto h-56 w-full">
            <BarChart data={yearData} margin={{ left: 0, right: 8, top: 8 }}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="year" tickLine={false} axisLine={false} tickMargin={8} minTickGap={16} />
              <YAxis tickLine={false} axisLine={false} width={72} tickFormatter={(v: number) => formatMoneyCompact(v * 100)} />
              <ChartTooltip
                cursor={{ fill: 'var(--muted)', opacity: 0.5 }}
                content={({ active, payload, label: year }) => {
                  const y = (payload?.[0]?.payload as (typeof yearData)[number] | undefined)?.cents
                  if (!active || !y) return null
                  return (
                    <TooltipBox title={String(year)}>
                      <TooltipRow color="var(--color-principal)" name={yearConfig.principal.label} value={formatMoney(y.paid - y.interest)} />
                      <TooltipRow color="var(--color-interest)" name={yearConfig.interest.label} value={formatMoney(y.interest)} />
                      {!same && <TooltipRow name={t('debts.plan.minInterest')} value={formatMoney(y.minInterest)} />}
                      {!same && y.minInterest > y.interest && (
                        <TooltipRow name={t('debts.plan.interestSaved')} value={formatMoney(y.minInterest - y.interest)} />
                      )}
                    </TooltipBox>
                  )
                }}
              />
              <ChartLegend content={<ChartLegendContent />} />
              <Bar dataKey="principal" stackId="pay" fill="var(--color-principal)" stroke="var(--background)" strokeWidth={1} maxBarSize={28} />
              <Bar dataKey="interest" stackId="pay" fill="var(--color-interest)" stroke="var(--background)"
                strokeWidth={1} radius={[4, 4, 0, 0]} maxBarSize={28} />
            </BarChart>
          </ChartContainer>
          <div className="max-h-80 overflow-auto rounded-md border">
            <Table>
              <TableHeader className="bg-background sticky top-0">
                <TableRow>
                  <TableHead rowSpan={2}>{t('debts.plan.year')}</TableHead>
                  <TableHead colSpan={2} className="text-center">{label('baseline')}</TableHead>
                  {!same && <TableHead colSpan={2} className="text-center">{label(strategy)}</TableHead>}
                  {!same && <TableHead rowSpan={2} className="text-right">{t('debts.plan.interestSaved')}</TableHead>}
                </TableRow>
                <TableRow>
                  <TableHead className="text-right">{t('debts.plan.paidYear')}</TableHead>
                  <TableHead className="text-right">{t('debts.schedule.interest')}</TableHead>
                  {!same && <TableHead className="text-right">{t('debts.plan.paidYear')}</TableHead>}
                  {!same && <TableHead className="text-right">{t('debts.schedule.interest')}</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {years.map((y) => (
                  <TableRow key={y.year}>
                    <TableCell>{y.year}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatMoney(y.minPaid)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatMoney(y.minInterest)}</TableCell>
                    {!same && (
                      <>
                        <TableCell className="text-right tabular-nums">{y.paid ? formatMoney(y.paid) : '—'}</TableCell>
                        <TableCell className="text-right tabular-nums">{y.paid ? formatMoney(y.interest) : '—'}</TableCell>
                        <TableCell className="text-positive text-right tabular-nums">
                          {y.minInterest > y.interest ? formatMoney(y.minInterest - y.interest) : ''}
                        </TableCell>
                      </>
                    )}
                  </TableRow>
                ))}
                <TableRow className="bg-muted/50 font-medium">
                  <TableCell>{t('dashboard.total')}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatMoney(sum('minPaid'))}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatMoney(sum('minInterest'))}</TableCell>
                  {!same && (
                    <>
                      <TableCell className="text-right tabular-nums">{formatMoney(sum('paid'))}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatMoney(sum('interest'))}</TableCell>
                      <TableCell className="text-positive text-right tabular-nums">
                        {sum('minInterest') > sum('interest') ? formatMoney(sum('minInterest') - sum('interest')) : ''}
                      </TableCell>
                    </>
                  )}
                </TableRow>
              </TableBody>
            </Table>
          </div>
          <p className="text-muted-foreground text-xs">{t(same ? 'debts.plan.yearsMinHint' : 'debts.plan.yearsHint')}</p>
        </div>

        <div className="grid gap-6 2xl:grid-cols-2">
          <div className="min-w-0 space-y-2">
            <h3 className="text-sm font-medium">{t('debts.plan.compare')}</h3>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('debts.plan.strategy')}</TableHead>
                  <TableHead>{t('debts.plan.debtFree')}</TableHead>
                  <TableHead className="text-right">{t('debts.plan.interestShort')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {LINES.map((s) => {
                  const r = result(s)
                  return (
                    <TableRow key={s} className={cn(s === strategy && 'bg-muted/50 font-medium')}>
                      <TableCell>
                        <span className="flex items-center gap-2">
                          <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: COLOR[s] }} />
                          {label(s)}
                          {s === strategy && <Badge variant="secondary">{t('debts.plan.chosen')}</Badge>}
                        </span>
                      </TableCell>
                      <TableCell>{doneText(r)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatMoney(r.total_interest_cents)}</TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
          <div className="min-w-0 space-y-2">
            <h3 className="text-sm font-medium">{t('debts.plan.order', { strategy: label(strategy) })}</h3>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8">#</TableHead>
                  <TableHead>{t('debts.name')}</TableHead>
                  <TableHead>{t('debts.plan.paidOff')}</TableHead>
                  <TableHead className="text-right">{t('debts.plan.interestShort')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {chosen.debts.map((o) => {
                  const faster = earlier(o.payoff_month, baseOutcome[o.debt_id] ?? null)
                  return (
                    <TableRow key={o.debt_id}>
                      <TableCell className="text-muted-foreground tabular-nums">{o.order}</TableCell>
                      <TableCell>{names[o.debt_id]}</TableCell>
                      <TableCell>
                        {o.payoff_month ? formatMonth(o.payoff_month) : t('debts.plan.never')}
                        {faster && <div className="text-positive text-xs">{faster}</div>}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{formatMoney(o.interest_cents)}</TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
        </div>
        <p className="text-muted-foreground text-xs">{t('debts.plan.assumptions')}</p>
      </CardContent>
    </Card>
  )
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg border p-4">
      <div className="text-muted-foreground text-sm">{label}</div>
      <div className="text-xl font-semibold tabular-nums">{value}</div>
      {hint && <div className="text-muted-foreground text-xs">{hint}</div>}
    </div>
  )
}
