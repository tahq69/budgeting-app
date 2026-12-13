import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from 'recharts'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, type ChartConfig } from '@/components/ui/chart'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { api, type PayoffPlan as Plan, type PayoffStrategy, type PayoffStrategyResult } from '../api'
import { formatMoney, formatMoneyCompact, formatMonth, formatMonthShort } from '../format'
import { TooltipBox, TooltipRow } from './ChartTooltip'
import { ErrorAlert } from './ErrorAlert'
import { MoneyInput } from './MoneyInput'

const STRATEGIES: PayoffStrategy[] = ['minimum', 'snowball', 'avalanche']
/** Fixed categorical colours per strategy, so a line keeps its colour whatever is chosen. */
const COLOR: Record<PayoffStrategy, string> = {
  minimum: 'var(--series-2)',
  snowball: 'var(--series-1)',
  avalanche: 'var(--series-3)',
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
  return <PlanEditor key={`${saved.data.extra_cents}-${saved.data.strategy}`} saved={saved.data} />
}

function PlanEditor({ saved }: { saved: Plan }) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const [extra, setExtra] = useState<number | null>(saved.extra_cents)
  const [strategy, setStrategy] = useState(saved.strategy)
  const [previewExtra, setPreviewExtra] = useState(saved.extra_cents)
  useEffect(() => {
    if (extra === null || extra < 0) return
    const timer = setTimeout(() => setPreviewExtra(extra), 350)
    return () => clearTimeout(timer)
  }, [extra])

  const preview = useQuery({
    queryKey: ['debts', 'plan', previewExtra],
    queryFn: () => api.get<Plan>(`/debts/plan?extra_cents=${previewExtra}`),
    placeholderData: keepPreviousData,
    enabled: previewExtra !== saved.extra_cents,
  })
  const plan = previewExtra === saved.extra_cents ? saved : (preview.data ?? saved)
  const save = useMutation({
    mutationFn: () => api.put<Plan>('/debts/plan', { extra_cents: extra ?? 0, strategy }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['debts'] }),
  })
  const dirty = (extra ?? 0) !== saved.extra_cents || strategy !== saved.strategy

  const result = (s: PayoffStrategy) => plan.strategies.find((r) => r.strategy === s)!
  const chosen = result(strategy)
  const minimum = result('minimum')
  const label = (s: PayoffStrategy) => t(`debts.plan.strategies.${s}`)
  const doneText = (r: PayoffStrategyResult) => (r.debt_free_month ? formatMonth(r.debt_free_month) : t('debts.plan.never'))
  const minimums = plan.monthly_payment_cents - plan.extra_cents

  const config = Object.fromEntries(STRATEGIES.map((s) => [s, { label: label(s), color: COLOR[s] }])) satisfies ChartConfig
  const length = Math.max(...plan.strategies.map((r) => r.balances.length))
  const total = plan.debts.reduce((s, d) => s + d.balance_cents, 0)
  const data = Array.from({ length: length + 1 }, (_, i) => ({
    month: addMonths(plan.start_month, i - 1),
    ...Object.fromEntries(
      plan.strategies.map((r) => [r.strategy, i === 0 ? total / 100 : i <= r.balances.length ? r.balances[i - 1] / 100 : null]),
    ),
  }))
  const names = Object.fromEntries(plan.debts.map((d) => [d.id, d.name]))

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('debts.plan.title')}</CardTitle>
        <CardDescription>{t('debts.plan.description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <ErrorAlert error={preview.error ?? save.error} />
        <div className="grid items-start gap-4 sm:grid-cols-[minmax(0,14rem)_minmax(0,16rem)_auto]">
          <Field>
            <FieldLabel htmlFor="plan-extra">{t('debts.plan.extra')}</FieldLabel>
            <MoneyInput id="plan-extra" value={extra} onChange={setExtra} />
            <FieldDescription>{t('debts.plan.extraHint')}</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="plan-strategy">{t('debts.plan.strategy')}</FieldLabel>
            <NativeSelect id="plan-strategy" className="w-full" value={strategy}
              onChange={(e) => setStrategy(e.target.value as Plan['strategy'])}>
              <NativeSelectOption value="avalanche">{label('avalanche')}</NativeSelectOption>
              <NativeSelectOption value="snowball">{label('snowball')}</NativeSelectOption>
            </NativeSelect>
            <FieldDescription>{t(`debts.plan.hints.${strategy}`)}</FieldDescription>
          </Field>
          <Button className="justify-self-start sm:mt-[1.6rem]" disabled={!dirty || extra === null || save.isPending} onClick={() => save.mutate()}>
            {t('debts.plan.save')}
          </Button>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <Stat label={t('debts.plan.debtFree')} value={doneText(chosen)}
            hint={chosen.months ? t('debts.plan.months', { count: chosen.months }) : undefined} />
          <Stat label={t('debts.plan.interest')} value={formatMoney(chosen.total_interest_cents)}
            hint={minimum.months && chosen.total_interest_cents < minimum.total_interest_cents
              ? t('debts.plan.saves', { amount: formatMoney(minimum.total_interest_cents - chosen.total_interest_cents) })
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
                        <TooltipRow key={String(p.dataKey)} color={COLOR[p.dataKey as PayoffStrategy]}
                          name={label(p.dataKey as PayoffStrategy)} value={formatMoney(Number(p.value) * 100)} />
                      ))}
                    </TooltipBox>
                  )
                }}
              />
              <ChartLegend content={<ChartLegendContent />} />
              {STRATEGIES.map((s) => (
                <Line key={s} dataKey={s} type="monotone" stroke={COLOR[s]} dot={false} connectNulls={false}
                  strokeWidth={2} strokeDasharray={s === 'minimum' ? '4 4' : undefined}
                  activeDot={{ r: 4, stroke: 'var(--card)', strokeWidth: 2 }} />
              ))}
            </LineChart>
          </ChartContainer>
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
                {STRATEGIES.map((s) => {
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
                {chosen.debts.map((o) => (
                  <TableRow key={o.debt_id}>
                    <TableCell className="text-muted-foreground tabular-nums">{o.order}</TableCell>
                    <TableCell>{names[o.debt_id]}</TableCell>
                    <TableCell>{o.payoff_month ? formatMonth(o.payoff_month) : t('debts.plan.never')}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatMoney(o.interest_cents)}</TableCell>
                  </TableRow>
                ))}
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
