import { ChevronRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { SETTINGS_SECTIONS } from './sections'

export function SettingsIndex() {
  const { t } = useTranslation()
  return (
    <div className="max-w-3xl space-y-4">
      <h1 className="text-2xl font-bold">{t('settings.title')}</h1>
      <ul className="bg-base-100 rounded-box divide-base-200 divide-y shadow">
        {SETTINGS_SECTIONS.map(({ path, key, icon: Icon }) => (
          <li key={path}>
            <Link to={path} className="hover:bg-base-200 flex items-center gap-4 p-4">
              <Icon className="text-primary shrink-0" size={22} />
              <div className="flex-1">
                <div className="font-medium">{t(`settings.sections.${key}.title`)}</div>
                <div className="text-base-content/60 text-sm">{t(`settings.sections.${key}.description`)}</div>
              </div>
              <ChevronRight size={18} className="opacity-40" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
