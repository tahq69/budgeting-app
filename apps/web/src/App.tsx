import { useTranslation } from 'react-i18next'
import { Navigate, Route, Routes } from 'react-router'
import { Spinner } from '@/components/ui/spinner'
import { useMe, useSetupStatus } from './auth'
import { Layout } from './components/Layout'
import { Accounts } from './pages/Accounts'
import { Dashboard } from './pages/Dashboard'
import { Debts } from './pages/Debts'
import { Import } from './pages/Import'
import { Login } from './pages/Login'
import { BackupsSettings } from './pages/settings/Backups'
import { CategoriesSettings } from './pages/settings/Categories'
import { MembersSettings } from './pages/settings/Members'
import { ProfileSettings } from './pages/settings/Profile'
import { RulesSettings } from './pages/settings/Rules'
import { SettingsIndex } from './pages/settings/SettingsIndex'
import { Recurring } from './pages/Recurring'
import { Savings } from './pages/Savings'
import { Transactions } from './pages/Transactions'
import { Setup } from './pages/Setup'

/** Remounts the app when the language changes so every formatted number and date follows it. */
export default function App() {
  const { i18n } = useTranslation()
  return <AppRoutes key={i18n.resolvedLanguage} />
}

function AppRoutes() {
  const setup = useSetupStatus()
  const me = useMe()

  if (setup.isPending || me.isPending) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <Spinner className="size-6" />
      </div>
    )
  }
  if (setup.data?.needs_setup) return <Setup />
  if (!me.data) return <Login />

  return (
    <Routes>
      <Route element={<Layout me={me.data} />}>
        <Route index element={<Dashboard />} />
        <Route path="debts" element={<Debts />} />
        <Route path="savings" element={<Savings />} />
        <Route path="recurring" element={<Recurring />} />
        <Route path="accounts" element={<Accounts />} />
        <Route path="transactions" element={<Transactions />} />
        <Route path="import" element={<Import />} />
        <Route path="settings">
          <Route index element={<SettingsIndex />} />
          <Route path="rules" element={<RulesSettings />} />
          <Route path="categories" element={<CategoriesSettings />} />
          <Route path="members" element={<MembersSettings />} />
          <Route path="profile" element={<ProfileSettings me={me.data} />} />
          <Route path="backups" element={<BackupsSettings />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}
