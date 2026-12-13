import { useTranslation } from 'react-i18next'

export function ComingSoon({ titleKey }: { titleKey: string }) {
  const { t } = useTranslation()
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{t(titleKey)}</h1>
      <div className="alert alert-info alert-soft">{t('common.comingSoon')}</div>
    </div>
  )
}
