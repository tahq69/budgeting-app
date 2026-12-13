import { ChevronLeft } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'

/** Common frame for a settings sub-page: back link, title, short description. */
export function SettingsPage({ section, children }: { section: string; children: ReactNode }) {
  const { t } = useTranslation()
  return (
    <div className="max-w-3xl space-y-4">
      <div>
        <Link to="/settings" className="link link-hover text-base-content/60 inline-flex items-center text-sm">
          <ChevronLeft size={14} /> {t('settings.title')}
        </Link>
        <h1 className="text-2xl font-bold">{t(`settings.sections.${section}.title`)}</h1>
        <p className="text-base-content/70 text-sm">{t(`settings.sections.${section}.description`)}</p>
      </div>
      {children}
    </div>
  )
}
