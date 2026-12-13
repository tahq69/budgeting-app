import { Navigate, Route, Routes } from 'react-router'
import { useMe, useSetupStatus } from './auth'
import { Layout } from './components/Layout'
import { Accounts } from './pages/Accounts'
import { ComingSoon } from './pages/ComingSoon'
import { Dashboard } from './pages/Dashboard'
import { Debts } from './pages/Debts'
import { Login } from './pages/Login'
import { Settings } from './pages/Settings'
import { Setup } from './pages/Setup'

export default function App() {
  const setup = useSetupStatus()
  const me = useMe()

  if (setup.isPending || me.isPending) {
    return <div className="flex min-h-dvh items-center justify-center"><span className="loading loading-spinner" /></div>
  }
  if (setup.data?.needs_setup) return <Setup />
  if (!me.data) return <Login />

  return (
    <Routes>
      <Route element={<Layout me={me.data} />}>
        <Route index element={<Dashboard />} />
        <Route path="debts" element={<Debts />} />
        <Route path="accounts" element={<Accounts />} />
        <Route path="transactions" element={<ComingSoon titleKey="nav.transactions" />} />
        <Route path="import" element={<ComingSoon titleKey="nav.import" />} />
        <Route path="settings" element={<Settings />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}
