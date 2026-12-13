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
import { NavLink, Outlet, useLocation } from 'react-router'
import { Separator } from '@/components/ui/separator'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from '@/components/ui/sidebar'
import { Toaster } from '@/components/ui/sonner'
import { api, type Me } from '../api'
import { SETTINGS_SECTIONS } from '../pages/settings/sections'

const NAV: { to: string; key: string; icon: LucideIcon }[] = [
  { to: '/', key: 'dashboard', icon: LayoutDashboard },
  { to: '/debts', key: 'debts', icon: CreditCard },
  { to: '/transactions', key: 'transactions', icon: ArrowDownUp },
  { to: '/accounts', key: 'accounts', icon: Wallet },
  { to: '/import', key: 'import', icon: Upload },
  { to: '/settings', key: 'settings', icon: Settings },
]

export function Layout({ me }: { me: Me }) {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const current = NAV.find((n) => (n.to === '/' ? pathname === '/' : pathname.startsWith(n.to)))
  return (
    <SidebarProvider>
      <AppSidebar me={me} />
      <SidebarInset>
        <header className="bg-background/95 sticky top-0 z-10 flex h-12 items-center gap-2 border-b px-4 backdrop-blur md:hidden">
          <SidebarTrigger className="-ml-1" />
          <Separator orientation="vertical" className="h-4" />
          <span className="font-medium">{current ? t(`nav.${current.key}`) : t('app.title')}</span>
        </header>
        <main className="mx-auto w-full max-w-6xl p-4 md:p-8">
          <Outlet />
        </main>
      </SidebarInset>
      <Toaster position="bottom-right" />
    </SidebarProvider>
  )
}

function AppSidebar({ me }: { me: Me }) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const { pathname } = useLocation()
  const { setOpenMobile } = useSidebar()
  const logout = useMutation({ mutationFn: () => api.post('/auth/logout'), onSuccess: () => qc.clear() })
  const isActive = (to: string) => (to === '/' ? pathname === '/' : pathname.startsWith(to))
  const close = () => setOpenMobile(false)

  return (
    <Sidebar>
      <SidebarHeader className="px-4 py-3">
        <div className="text-lg font-semibold">{t('app.title')}</div>
        <div className="text-muted-foreground text-sm">{me.household.name}</div>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {NAV.map(({ to, key, icon: Icon }) => (
                <SidebarMenuItem key={to}>
                  <SidebarMenuButton asChild isActive={to === '/settings' ? pathname === to : isActive(to)}>
                    <NavLink to={to} onClick={close}>
                      <Icon /> <span>{t(`nav.${key}`)}</span>
                    </NavLink>
                  </SidebarMenuButton>
                  {to === '/settings' && (
                    <SidebarMenuSub>
                      {SETTINGS_SECTIONS.map(({ path, key: sKey }) => (
                        <SidebarMenuSubItem key={path}>
                          <SidebarMenuSubButton asChild isActive={pathname === `/settings/${path}`}>
                            <NavLink to={`/settings/${path}`} onClick={close}>
                              <span>{t(`settings.sections.${sKey}.title`)}</span>
                            </NavLink>
                          </SidebarMenuSubButton>
                        </SidebarMenuSubItem>
                      ))}
                    </SidebarMenuSub>
                  )}
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton onClick={() => logout.mutate()} tooltip={t('nav.logout')}>
              <LogOut /> <span className="flex-1">{me.user.display_name}</span>
              <span className="text-muted-foreground text-xs">{t('nav.logout')}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  )
}
