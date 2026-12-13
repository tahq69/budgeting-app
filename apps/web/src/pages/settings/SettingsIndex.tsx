import { ChevronRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { Card } from '@/components/ui/card'
import { PageHeader } from '../../components/PageHeader'
import { SETTINGS_SECTIONS } from './sections'

export function SettingsIndex() {
  const { t } = useTranslation()
  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader title={t('settings.title')} />
      <Card className="gap-0 divide-y py-0">
        {SETTINGS_SECTIONS.map(({ path, key, icon: Icon }) => (
          <Link key={path} to={path} className="hover:bg-muted/50 flex items-center gap-4 p-4 transition-colors">
            <Icon className="text-muted-foreground size-5 shrink-0" />
            <div className="flex-1">
              <div className="font-medium">{t(`settings.sections.${key}.title`)}</div>
              <div className="text-muted-foreground text-sm">{t(`settings.sections.${key}.description`)}</div>
            </div>
            <ChevronRight className="text-muted-foreground size-4" />
          </Link>
        ))}
      </Card>
    </div>
  )
}
