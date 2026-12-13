import { DatabaseBackup, KeyRound, ListChecks, Tags, Users, type LucideIcon } from 'lucide-react'

/** Settings sub-pages: used by the sidebar submenu and the settings overview. */
export const SETTINGS_SECTIONS: { path: string; key: string; icon: LucideIcon }[] = [
  { path: 'rules', key: 'rules', icon: ListChecks },
  { path: 'categories', key: 'categories', icon: Tags },
  { path: 'members', key: 'members', icon: Users },
  { path: 'profile', key: 'profile', icon: KeyRound },
  { path: 'backups', key: 'backups', icon: DatabaseBackup },
]
