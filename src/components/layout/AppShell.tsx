import { useState, type ComponentType, type ReactNode } from 'react'
import { matchPath, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { ChevronDown, Leaf, LogOut, Menu, X } from 'lucide-react'
import { useAuth, useMyEmployee, useMyRoles } from '@/lib/auth'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/Button'
import NotificationBell from '@/components/NotificationBell'

export interface NavItem {
  to: string
  label: string
  icon: ComponentType<{ className?: string }>
}

// A titled, collapsible section of the menu (admin). Plain items and groups
// can be mixed; the employee menu stays a flat list.
export interface NavGroup {
  label: string
  icon: ComponentType<{ className?: string }>
  items: NavItem[]
}
export type NavEntry = NavItem | NavGroup
const isGroup = (e: NavEntry): e is NavGroup => 'items' in e

export default function AppShell({ nav, title }: { nav: NavEntry[]; title: string }) {
  const { user, signOut } = useAuth()
  const { data: employee } = useMyEmployee()
  const { data: roles = [] } = useMyRoles()
  const navigate = useNavigate()
  const [drawerOpen, setDrawerOpen] = useState(false)

  const primaryRole = roles[0]?.role
  const displayName = employee?.full_name ?? user?.email ?? 'Flax user'

  async function handleSignOut() {
    await signOut()
    navigate('/login', { replace: true })
  }

  return (
    <div className="min-h-screen min-h-[100svh] bg-background">
      {drawerOpen ? (
        <button
          aria-label="Close menu"
          onClick={() => setDrawerOpen(false)}
          className="fixed inset-0 z-40 bg-black/40 md:hidden"
        />
      ) : null}
      <Sidebar
        nav={nav}
        title={title}
        drawerOpen={drawerOpen}
        onNavigate={() => setDrawerOpen(false)}
      />
      <div className="md:pl-60">
        <Header
          name={displayName}
          role={primaryRole ?? 'user'}
          onSignOut={handleSignOut}
          onOpenDrawer={() => setDrawerOpen(true)}
        />
        <main
          className="mx-auto w-full max-w-6xl px-4 py-6 md:px-6 md:py-8"
          style={{
            paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom))',
            paddingLeft: 'max(1rem, env(safe-area-inset-left))',
            paddingRight: 'max(1rem, env(safe-area-inset-right))',
          }}>
          <Outlet />
        </main>
      </div>
    </div>
  )
}

function Sidebar({
  nav,
  title,
  drawerOpen,
  onNavigate,
}: {
  nav: NavEntry[]
  title: string
  drawerOpen: boolean
  onNavigate: () => void
}) {
  const { pathname } = useLocation()
  const hasActive = (g: NavGroup) => g.items.some((i) => matchPath({ path: i.to, end: true }, pathname))
  // Collapsed groups are remembered per browser; the group holding the
  // current page is always open.
  const [closed, setClosed] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem('nav-closed') ?? '{}') as Record<string, boolean>
    } catch {
      return {}
    }
  })
  const toggle = (label: string) =>
    setClosed((c) => {
      const next = { ...c, [label]: !c[label] }
      try {
        localStorage.setItem('nav-closed', JSON.stringify(next))
      } catch {
        /* storage blocked */
      }
      return next
    })
  return (
    <aside
      className={cn(
        'fixed inset-y-0 left-0 z-50 flex w-60 flex-col border-r border-border bg-surface transition-transform md:translate-x-0',
        drawerOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0',
      )}
    >
      <div
        className="box-content flex h-16 shrink-0 items-center justify-between border-b border-border px-5"
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
      >
        <div className="flex items-center gap-2">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-primary/15 text-primary">
            <Leaf className="h-4 w-4" />
          </span>
          <div>
            <div className="text-sm font-semibold leading-tight">Flax HR</div>
            <div className="text-xs text-muted-foreground">{title}</div>
          </div>
        </div>
        <button
          aria-label="Close menu"
          onClick={onNavigate}
          className="rounded p-1 text-muted-foreground hover:bg-muted md:hidden"
        >
          <X className="h-5 w-5" />
        </button>
      </div>
      <nav className="flex flex-1 flex-col gap-1 overflow-y-auto overscroll-contain p-3 [scrollbar-width:thin]">
        {nav.map((entry) => {
          if (!isGroup(entry)) return <NavRow key={entry.to} item={entry} onNavigate={onNavigate} />
          const open = hasActive(entry) || !closed[entry.label]
          return (
            <div key={entry.label} className="mt-2 first:mt-0">
              <button
                type="button"
                onClick={() => toggle(entry.label)}
                aria-expanded={open}
                className="flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground hover:text-foreground"
              >
                <entry.icon className="h-3.5 w-3.5 shrink-0" />
                <span className="flex-1 text-left">{entry.label}</span>
                <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', open ? '' : '-rotate-90')} />
              </button>
              {open ? (
                <div className="mt-0.5 flex flex-col gap-0.5">
                  {entry.items.map((item) => (
                    <NavRow key={item.to} item={item} onNavigate={onNavigate} nested />
                  ))}
                </div>
              ) : null}
            </div>
          )
        })}
      </nav>
    </aside>
  )
}

function NavRow({ item, onNavigate, nested }: { item: NavItem; onNavigate: () => void; nested?: boolean }) {
  return (
    <NavLink
      to={item.to}
      end
      onClick={onNavigate}
      className={({ isActive }) =>
        cn(
          'flex items-center gap-3 rounded-md px-3 text-sm leading-tight transition-colors',
          nested ? 'py-2 pl-5' : 'py-2.5',
          isActive
            ? 'bg-primary/10 text-foreground font-medium'
            : 'text-muted-foreground hover:bg-muted hover:text-foreground',
        )
      }
    >
      <item.icon className="h-4 w-4 shrink-0" />
      <span className="truncate">{item.label}</span>
    </NavLink>
  )
}

function Header({
  name,
  role,
  onSignOut,
  onOpenDrawer,
}: {
  name: string
  role: string
  onSignOut: () => void
  onOpenDrawer: () => void
}) {
  return (
    <header
      className="sticky top-0 z-30 box-content flex h-16 items-center justify-between gap-3 border-b border-border bg-surface px-4 md:justify-end md:px-6"
      style={{ paddingTop: 'env(safe-area-inset-top)' }}
    >
      <button
        aria-label="Open menu"
        onClick={onOpenDrawer}
        className="rounded p-2 text-muted-foreground hover:bg-muted md:hidden"
      >
        <Menu className="h-5 w-5" />
      </button>
      <div className="flex items-center gap-3">
        <NotificationBell
          basePath={role === 'admin' || role === 'hr' ? '/admin' : '/me'}
        />
        <div className="text-right leading-tight">
          <div className="max-w-[40vw] truncate text-sm font-medium md:max-w-none">{name}</div>
          <div className="text-xs capitalize text-muted-foreground">{role}</div>
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={onSignOut}
          className="shrink-0"
          aria-label="Sign out"
        >
          <LogOut className="h-4 w-4" />
          <span className="hidden sm:inline">Sign out</span>
        </Button>
      </div>
    </header>
  )
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string
  description?: ReactNode
  actions?: ReactNode
}) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description ? (
          <p className="mt-1 text-sm text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="shrink-0">{actions}</div> : null}
    </div>
  )
}
