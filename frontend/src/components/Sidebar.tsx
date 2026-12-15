import React, { useEffect, useState } from 'react'
import { NavLink } from 'react-router-dom'
import {
  LayoutDashboard,
  ShieldCheck,
  Users,
  Globe,
  FileText,
  ScrollText,
  Network,
  RefreshCw,
  BarChart3,
  LogOut,
  Moon,
  Sun,
  ShieldCheck as BrandShield,
} from 'lucide-react'
import clsx from 'clsx'
import { useTheme } from '../theme/ThemeContext'
import { authApi } from '../api/client'

const navGroups = [
  {
    label: 'Monitor',
    items: [
      { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
      { to: '/logs', label: 'Realtime Logs', icon: ScrollText },
      { to: '/reports', label: 'Reports', icon: BarChart3 },
    ],
  },
  {
    label: 'Protection',
    items: [
      { to: '/ads-profiles', label: 'Ads Profiles', icon: ShieldCheck },
      { to: '/list-files', label: 'List Files', icon: FileText },
      { to: '/list-updates', label: 'List Updates', icon: RefreshCw },
    ],
  },
  {
    label: 'Network',
    items: [
      { to: '/groups', label: 'Groups', icon: Users },
      { to: '/dns', label: 'Custom DNS', icon: Globe },
      { to: '/upstreams', label: 'Upstream DNS', icon: Network },
    ],
  },
]

interface SidebarProps {
  isDarkMode: boolean
  toggleTheme: () => void
  isOpen: boolean
  onClose: () => void
}

export default function Sidebar({ isDarkMode, toggleTheme, isOpen, onClose }: SidebarProps) {
  const {
    fontSizePercent,
    canDecreaseFontSize,
    canIncreaseFontSize,
    decreaseFontSize,
    increaseFontSize,
  } = useTheme()
  const [authEnabled, setAuthEnabled] = useState(false)

  useEffect(() => {
    authApi.session()
      .then((session) => setAuthEnabled(session.authEnabled))
      .catch(() => setAuthEnabled(false))
  }, [])

  const signOut = async () => {
    try {
      await authApi.logout()
    } finally {
      // Reloading re-runs the session check in AuthGate, which shows the sign-in form.
      window.location.reload()
    }
  }

  return (
    <aside
      className={clsx(
        'fixed inset-y-0 left-0 z-40 flex min-h-screen w-60 transform flex-col border-r border-gray-200 bg-white text-gray-600 transition-transform duration-200 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-300',
        isOpen ? 'translate-x-0' : '-translate-x-full',
        'md:static md:translate-x-0 md:z-auto'
      )}
    >
      <div className="flex items-center gap-3 border-b border-gray-200 px-5 py-4 dark:border-gray-800">
        <BrandShield className="text-emerald-600 dark:text-emerald-400" size={23} />
        <div className="min-w-0">
          <span className="block text-lg font-bold leading-tight tracking-tight text-gray-900 dark:text-white">Blocky</span>
          <span className="block text-xs text-gray-500 dark:text-gray-400">DNS protection</span>
        </div>
        <button
          type="button"
          onClick={toggleTheme}
          className="ml-auto rounded-md border border-gray-200 bg-white p-2 text-gray-600 transition hover:bg-gray-100 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
          aria-label="Toggle color theme"
        >
          {isDarkMode ? <Sun size={16} /> : <Moon size={16} />}
        </button>
      </div>

      <nav aria-label="Main navigation" className="flex-1 space-y-5 overflow-y-auto px-3 py-5">
        {navGroups.map(({ label: groupLabel, items }) => (
          <section key={groupLabel} aria-label={groupLabel}>
            <h2 className="mb-2 px-3 text-[0.6875rem] font-semibold uppercase tracking-wider text-gray-400 dark:text-gray-500">
              {groupLabel}
            </h2>
            <div className="space-y-1">
              {items.map(({ to, label, icon: Icon, end }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={end}
                  onClick={onClose}
                  className={({ isActive }) =>
                    clsx(
                      'flex items-center gap-3 rounded-md border-l-2 px-3 py-2.5 text-sm font-medium transition-colors',
                      isActive
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-800 dark:border-emerald-400 dark:bg-emerald-950/40 dark:text-emerald-300'
                        : 'border-transparent text-gray-600 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-300 dark:hover:bg-gray-800 dark:hover:text-white'
                    )
                  }
                >
                  <Icon size={18} strokeWidth={1.8} />
                  {label}
                </NavLink>
              ))}
            </div>
          </section>
        ))}
      </nav>

      <div className="border-t border-gray-200 px-5 py-3 dark:border-gray-800">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-gray-500 dark:text-gray-400">Font size</span>
          <div className="flex items-center gap-1" role="group" aria-label="Font size">
            <button
              type="button"
              onClick={decreaseFontSize}
              disabled={!canDecreaseFontSize}
              aria-label="Decrease font size"
              className="rounded-md border border-gray-200 bg-white px-2 py-1 text-xs font-medium text-gray-600 transition hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
            >
              A-
            </button>
            <span className="w-11 text-center text-xs tabular-nums text-gray-500 dark:text-gray-400" aria-live="polite">
              {fontSizePercent}%
            </span>
            <button
              type="button"
              onClick={increaseFontSize}
              disabled={!canIncreaseFontSize}
              aria-label="Increase font size"
              className="rounded-md border border-gray-200 bg-white px-2 py-1 text-xs font-medium text-gray-600 transition hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
            >
              A+
            </button>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-gray-200 px-5 py-3 text-xs text-gray-400 dark:border-gray-800 dark:text-gray-500">
        <span>Blocky WebUI v1.0</span>
        {authEnabled && (
          <button
            type="button"
            onClick={signOut}
            className="inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm font-medium text-gray-600 transition-colors hover:bg-gray-100 hover:text-gray-900 dark:text-gray-300 dark:hover:bg-gray-800 dark:hover:text-white"
          >
            <LogOut size={16} strokeWidth={1.8} />
            Sign out
          </button>
        )}
      </div>
    </aside>
  )
}
