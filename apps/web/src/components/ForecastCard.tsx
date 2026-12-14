import { useQuery } from '@tanstack/react-query'
import { TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { CartesianGrid, Line, LineChart, ReferenceLine, XAxis, YAxis } from 'recharts'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ChartContainer, ChartTooltip, type ChartConfig } from '@/components/ui/chart'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { api, type Forecast } from '../api'
import { formatDate, formatMoney, formatMoneyCompact, formatShortDate } from '../format'
import { TooltipBox, TooltipRow } from './ChartTooltip'

const RANGES = [30, 60, 90] as const
const ROWS = 8
const STALE_DAYS = 7

const daysBetween = (from: string, to: string) =>
  Math.round((new Date(to).getTime() - new Date(from).getTime()) / 86_400_000)

/** Dashboard card: what the everyday accounts will hold until payday and over the next weeks. */
export function ForecastCard() {
  const { t } = useTranslation()
  const [days, setDays] = useState<number>(60)
  const [showAll, setShowAll] = useState(false)
  const forecast = useQuery({
    queryKey: ['forecast', days],
    queryFn: () => api.get<Forecast>(`/forecast?days=${days}`),
  })
  const f = forecast.data
  if (!f || f.accounts.length === 0) return null

  const config = { balance: { label: t('forecast.balance'), color: 'var(--series-1)' } } satisfies ChartConfig
  const data = f.daily.map((d) => ({ date: d.date, balance: d.balance_cents / 100 }))
  const min = Math.min(...f.daily.map((d) => d.balance_cents))
  const accountName = new Map(f.accounts.map((a) => [a.account_id, a.name]))
  const short = f.accounts.filter((a) => a.lowest_cents < 0)
  const stale = f.as_of !== null && daysBetween(f.as_of, f.today) > STALE_DAYS
  const late = f.events.filter((e) => e.late)
  const events = showAll ? f.events : f.events.slice(0, ROWS)

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('forecast.title')}</CardTitle>
        <CardDescription>
          {f.payday
            ? t('forecast.untilPayday', { date: formatDate(f.payday), name: f.payday_name })
            : t('forecast.untilMonthEnd', { date: formatDate(f.free_until) })}
        </CardDescription>
        <CardAction>
          <NativeSelect aria-label={t('forecast.range')} value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {RANGES.map((d) => (
              <NativeSelectOption key={d} value={d}>{t('forecast.days', { count: d })}</NativeSelectOption>
            ))}
          </NativeSelect>
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <div className="text-muted-foreground text-sm">{t('forecast.free')}</div>
            <div className={cn('text-3xl font-semibold tabular-nums', f.free_cents < 0 ? 'text-negative' : 'text-positive')}>
              {formatMoney(f.free_cents)}
            </div>
            <div className="text-muted-foreground text-xs">{t('forecast.freeHint')}</div>
          </div>
          <div>
            <div className="text-muted-foreground text-sm">{t('forecast.now')}</div>
            <div className="text-xl font-medium tabular-nums">{formatMoney(f.balance_cents)}</div>
            {f.as_of && <div className="text-muted-foreground text-xs">{t('forecast.asOf', { date: formatDate(f.as_of) })}</div>}
          </div>
        </div>

        {(stale || late.length > 0 || short.length > 0) && (
          <Alert className="border-warning">
            <TriangleAlert className="text-warning" />
            <AlertDescription className="space-y-1">
              {stale && f.as_of && (
                <p>
                  {t('forecast.stale', { date: formatDate(f.as_of) })}{' '}
                  <Link to="/import" className="underline">{t('forecast.importLink')}</Link>
                </p>
              )}
              {late.length > 0 && <p>{t('forecast.late', { count: late.length })}</p>}
              {short.map((a) => (
                <p key={a.account_id}>
                  {t('forecast.short', { account: a.name, amount: formatMoney(a.lowest_cents), date: formatDate(a.lowest_on) })}
                </p>
              ))}
            </AlertDescription>
          </Alert>
        )}

        <ChartContainer config={config} className="aspect-auto h-48 w-full">
          <LineChart data={data} margin={{ left: 0, right: 8, top: 8 }}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="date" tickLine={false} axisLine={false} tickMargin={8} minTickGap={32}
              tickFormatter={formatShortDate} />
            <YAxis tickLine={false} axisLine={false} width={64} tickFormatter={(v: number) => formatMoneyCompact(v * 100)} />
            {min < 0 && <ReferenceLine y={0} stroke="var(--destructive)" strokeDasharray="4 4" />}
            {f.payday && <ReferenceLine x={f.payday} stroke="var(--muted-foreground)" strokeDasharray="4 4" />}
            <ChartTooltip
              cursor={{ stroke: 'var(--border)' }}
              content={({ active, payload, label }) => {
                if (!active || !payload?.length) return null
                const day = String(label)
                const that = f.events.filter((e) => (e.late ? f.today : e.date) === day && !e.to_account_id)
                return (
                  <TooltipBox title={formatDate(day)}>
                    <TooltipRow color="var(--color-balance)" name={t('forecast.balance')}
                      value={formatMoney(Number(payload[0].value) * 100)} />
                    {that.map((e) => (
                      <TooltipRow key={`${e.key}-${e.date}`} name={e.name} value={formatMoney(e.amount_cents)} />
                    ))}
                  </TooltipBox>
                )
              }}
            />
            <Line dataKey="balance" type="stepAfter" stroke="var(--color-balance)" strokeWidth={2} dot={false}
              activeDot={{ r: 4, stroke: 'var(--card)', strokeWidth: 2 }} />
          </LineChart>
        </ChartContainer>

        {f.events.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t('forecast.empty')}</p>
        ) : (
          <div className="space-y-2">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('forecast.date')}</TableHead>
                  <TableHead>{t('forecast.what')}</TableHead>
                  <TableHead className="hidden sm:table-cell">{t('forecast.account')}</TableHead>
                  <TableHead className="text-right">{t('forecast.amount')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {events.map((e) => (
                  <TableRow key={`${e.key}-${e.date}`}>
                    <TableCell className="whitespace-nowrap">
                      {formatShortDate(e.date)}
                      {e.late && <Badge variant="outline" className="border-warning ml-2">{t('forecast.lateBadge')}</Badge>}
                    </TableCell>
                    <TableCell className="max-w-48 truncate">{e.name}</TableCell>
                    <TableCell className="text-muted-foreground hidden sm:table-cell">
                      {e.to_account_id
                        ? `${accountName.get(e.account_id)} → ${accountName.get(e.to_account_id)}`
                        : accountName.get(e.account_id)}
                    </TableCell>
                    <TableCell className={cn('text-right tabular-nums',
                      e.to_account_id ? 'text-muted-foreground' : e.amount_cents < 0 ? 'text-negative' : 'text-positive')}>
                      {formatMoney(e.amount_cents)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {f.events.length > ROWS && (
              <Button variant="ghost" size="sm" onClick={() => setShowAll(!showAll)}>
                {showAll ? t('forecast.showLess') : t('forecast.showAll', { count: f.events.length })}
              </Button>
            )}
          </div>
        )}
        <p className="text-muted-foreground text-xs">{t('forecast.note')}</p>
      </CardContent>
    </Card>
  )
}
