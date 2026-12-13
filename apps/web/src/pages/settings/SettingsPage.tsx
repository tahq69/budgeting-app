import { ChevronLeft } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { PageHeader } from '../../components/PageHeader'

/** Common frame for a settings sub-page: back link, title, short description. */
export function SettingsPage({ section, children }: { section: string; children: ReactNode }) {
  const { t } = useTranslation()
  return (
    <div className="max-w-3xl space-y-6">
      <div className="space-y-1">
        <Link to="/settings" className="text-muted-foreground inline-flex items-center text-sm hover:underline">
          <ChevronLeft className="size-4" /> {t('settings.title')}
        </Link>
        <PageHeader title={t(`settings.sections.${section}.title`)}
          description={t(`settings.sections.${section}.description`)} />
      </div>
      {children}
    </div>
  )
}
