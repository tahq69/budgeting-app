import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  ArrowDownUp,
  CreditCard,
  LayoutDashboard,
  Coins,
  LogOut,
  PiggyBank,
  Repeat,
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
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from '@/components/ui/sidebar'
import { Toaster } from '@/components/ui/sonner'
import { api, type Me } from '../api'
import { SETTINGS_SECTIONS } from '../pages/settings/sections'
import { PreferencesMenu } from './PreferencesMenu'

const NAV: { to: string; key: string; icon: LucideIcon }[] = [
  { to: '/', key: 'dashboard', icon: LayoutDashboard },
  { to: '/debts', key: 'debts', icon: CreditCard },
  { to: '/savings', key: 'savings', icon: PiggyBank },
  { to: '/recurring', key: 'recurring', icon: Repeat },
  { to: '/transactions', key: 'transactions', icon: ArrowDownUp },
  { to: '/accounts', key: 'accounts', icon: Wallet },
  { to: '/import', key: 'import', icon: Upload },
  { to: '/settings', key: 'settings', icon: Settings },
]

/** The sidebar remembers collapsed/expanded in the `sidebar_state` cookie (written by shadcn's SidebarProvider). */
function sidebarDefaultOpen(): boolean {
  return !document.cookie.split('; ').includes('sidebar_state=false')
}

export function Layout({ me }: { me: Me }) {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const current = NAV.find((n) => (n.to === '/' ? pathname === '/' : pathname.startsWith(n.to)))
  return (
    <SidebarProvider defaultOpen={sidebarDefaultOpen()}>
      <AppSidebar me={me} />
      <SidebarInset>
        <header className="bg-background/95 sticky top-0 z-10 flex h-12 items-center gap-2 border-b px-4 backdrop-blur">
          <SidebarTrigger className="-ml-1" title={t('prefs.toggleSidebar')} />
          <Separator orientation="vertical" className="h-4" />
          <span className="flex-1 truncate font-medium">{current ? t(`nav.${current.key}`) : t('app.title')}</span>
          <PreferencesMenu />
        </header>
        <main className="w-full max-w-6xl p-4 md:p-8">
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
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" asChild>
              <NavLink to="/" onClick={close}>
                <div className="bg-sidebar-primary text-sidebar-primary-foreground flex aspect-square size-8 items-center justify-center rounded-lg">
                  <Coins className="size-4" />
                </div>
                <div className="grid flex-1 text-left leading-tight">
                  <span className="truncate font-semibold">{t('app.title')}</span>
                  <span className="text-muted-foreground truncate text-xs">{me.household.name}</span>
                </div>
              </NavLink>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {NAV.map(({ to, key, icon: Icon }) => (
                <SidebarMenuItem key={to}>
                  <SidebarMenuButton
                    asChild
                    tooltip={t(`nav.${key}`)}
                    isActive={to === '/settings' ? pathname === to : isActive(to)}
                  >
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
      <SidebarRail />
    </Sidebar>
  )
}
