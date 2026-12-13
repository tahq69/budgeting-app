import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  ArrowDownUp,
  CreditCard,
  LayoutDashboard,
  LogOut,
  Settings,
  Upload,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { NavLink, Outlet } from 'react-router'
import { api, type Me } from '../api'
import { SETTINGS_SECTIONS } from '../pages/settings/sections'

const NAV: { to: string; key: string; icon: LucideIcon; mobile: boolean }[] = [
  { to: '/', key: 'dashboard', icon: LayoutDashboard, mobile: true },
  { to: '/debts', key: 'debts', icon: CreditCard, mobile: true },
  { to: '/transactions', key: 'transactions', icon: ArrowDownUp, mobile: true },
  { to: '/accounts', key: 'accounts', icon: Wallet, mobile: false },
  { to: '/import', key: 'import', icon: Upload, mobile: true },
  { to: '/settings', key: 'settings', icon: Settings, mobile: true },
]

export function Layout({ me }: { me: Me }) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const logout = useMutation({
    mutationFn: () => api.post('/auth/logout'),
    onSuccess: () => qc.clear(),
  })

  return (
    <div className="flex min-h-dvh">
      {/* Sidebar: tablets and desktop */}
      <aside className="bg-base-200 hidden w-60 shrink-0 flex-col p-3 md:flex">
        <div className="px-3 py-2">
          <div className="text-xl font-bold">{t('app.title')}</div>
          <div className="text-base-content/60 text-sm">{me.household.name}</div>
        </div>
        <ul className="menu w-full grow">
          {NAV.map(({ to, key, icon: Icon }) => (
            <li key={to}>
              <NavLink to={to} end={to === '/' || to === '/settings'}
                className={({ isActive }) => (isActive ? 'menu-active' : '')}>
                <Icon size={18} /> {t(`nav.${key}`)}
              </NavLink>
              {to === '/settings' && (
                <ul>
                  {SETTINGS_SECTIONS.map(({ path, key: sKey, icon: SIcon }) => (
                    <li key={path}>
                      <NavLink to={`/settings/${path}`} className={({ isActive }) => (isActive ? 'menu-active' : '')}>
                        <SIcon size={16} /> {t(`settings.sections.${sKey}.title`)}
                      </NavLink>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
        <div className="flex items-center justify-between px-3 py-2">
          <span className="text-sm">{me.user.display_name}</span>
          <button className="btn btn-ghost btn-sm" onClick={() => logout.mutate()} title={t('nav.logout')}>
            <LogOut size={16} />
          </button>
        </div>
      </aside>

      <main className="w-full min-w-0 p-4 pb-24 md:p-8 md:pb-8">
        <Outlet />
      </main>

      {/* Bottom dock: phones */}
      <nav className="dock dock-sm md:hidden">
        {NAV.filter((n) => n.mobile).map(({ to, key, icon: Icon }) => (
          <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => (isActive ? 'dock-active' : '')}>
            <Icon size={20} />
            <span className="dock-label">{t(`nav.${key}`)}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
