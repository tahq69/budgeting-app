import { useTranslation } from 'react-i18next'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import type { Rule, RuleApplyResult } from '../../api'
import { formatMoney, formatShortDate } from '../../format'
import { categoryLabel, useAccounts, useCategories } from '../../queries'

/** Shows, rule by rule, which transactions "apply rules" just changed. */
export function RuleApplyDialog({ result, onClose }: { result: RuleApplyResult | null; onClose: () => void }) {
  const { t } = useTranslation()
  const categories = useCategories()
  const accounts = useAccounts()
  const target = (r: Rule) =>
    r.action === 'transfer' ? t('rules.asTransfer') : categoryLabel(categories.data, r.category_id)
  const accountName = (id: number) => accounts.data?.find((a) => a.id === id)?.name ?? ''

  return (
    <Dialog open={result !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t('rules.appliedTitle')}</DialogTitle>
          <DialogDescription>
            {t('rules.applied', { count: (result?.categorized ?? 0) + (result?.transfers ?? 0) })}.{' '}
            {t('rules.appliedHint')}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-5">
          {result?.changes.map(({ rule, transactions }) => (
            <section key={rule.id} className="space-y-1">
              <h3 className="flex flex-wrap items-center gap-2 text-sm font-medium">
                <code className="bg-muted rounded px-1.5 py-0.5 text-xs">{rule.pattern}</code>
                <span className="text-muted-foreground">→</span>
                <span>{target(rule)}</span>
                <Badge variant="secondary">{transactions.length}</Badge>
              </h3>
              <ul className="divide-y rounded-md border text-sm">
                {transactions.map((tx) => (
                  <li key={tx.id} className="flex items-center gap-3 px-3 py-1.5">
                    <span className="text-muted-foreground w-14 shrink-0 text-xs">{formatShortDate(tx.booked_on)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{tx.counterparty || tx.description}</span>
                      {tx.counterparty && tx.description && (
                        <span className="text-muted-foreground block truncate text-xs">{tx.description}</span>
                      )}
                    </span>
                    <span className="text-muted-foreground hidden text-xs sm:inline">{accountName(tx.account_id)}</span>
                    <span className={cn('shrink-0 tabular-nums', tx.amount_cents > 0 && 'text-positive')}>
                      {formatMoney(tx.amount_cents)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}
