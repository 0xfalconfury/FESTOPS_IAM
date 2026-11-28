import {
  CalendarRange,
  Clock,
  DollarSign,
  FileText,
  KeyRound,
  LogOut,
  Menu,
  Shield,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import React, { useMemo, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../../features/auth/auth.store.ts';
import { Button } from '../ui/button.tsx';

interface NavItem {
  to: string;
  label: string;
  section: string;
  requiredPermission?: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  {
    to: '/fests',
    label: 'Festival Directory',
    section: 'Operations / Festivals',
    requiredPermission: 'fest:read',
    icon: CalendarRange,
  },
  {
    to: '/fests/budgets',
    label: 'Budget Approvals',
    section: 'Operations / Budgets',
    requiredPermission: 'budget:approve',
    icon: DollarSign,
  },
  {
    to: '/shifts',
    label: 'Volunteer Shifts',
    section: 'Operations / Volunteer Shifts',
    requiredPermission: 'shift:manage',
    icon: Clock,
  },
  {
    to: '/rbac/approvals',
    label: 'Fees & User Approval',
    section: 'Identity & Access / Fees & User Approval',
    requiredPermission: 'user:approve',
    icon: UserCheck,
  },
  {
    to: '/rbac/admins',
    label: 'Administrators',
    section: 'Identity & Access / Admins',
    requiredPermission: 'admin:read',
    icon: Users,
  },
  {
    to: '/rbac/roles',
    label: 'Roles & Permissions',
    section: 'Identity & Access / RBAC Matrix',
    requiredPermission: 'role:manage',
    icon: Shield,
  },
  {
    to: '/audit',
    label: 'Audit Logs',
    section: 'Governance / Audit Ledger',
    requiredPermission: 'audit:read',
    icon: FileText,
  },
  {
    to: '/sessions',
    label: 'Session Security',
    section: 'Identity & Access / Sessions',
    icon: KeyRound,
  },
];

export function AppLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const admin = useAuthStore((s) => s.admin);
  const logout = useAuthStore((s) => s.logout);
  const hasPermission = useAuthStore((s) => s.hasPermission);

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const visibleNavItems = useMemo(
    () =>
      NAV_ITEMS.filter(
        (item) => !item.requiredPermission || hasPermission(item.requiredPermission)
      ),
    [hasPermission, admin?.permissions]
  );

  const activeBreadcrumb = useMemo(() => {
    const matched = NAV_ITEMS.find((item) => location.pathname === item.to);
    if (matched) return matched.section;
    if (location.pathname === '/unauthorized') return 'Access Control / Restricted';
    return 'Operations';
  }, [location.pathname]);

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const renderSidebarNav = (onNavigate?: () => void) => (
    <div className="flex h-full flex-col justify-between bg-white">
      <div>
        <div className="flex h-16 items-center border-b border-slate-200 px-6">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
            FestOps
          </span>
        </div>

        <nav className="space-y-1 px-3 py-5" aria-label="Primary Sidebar Navigation">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/fests'}
                onClick={onNavigate}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-colors duration-150 whitespace-nowrap ${
                    isActive
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}
        </nav>
      </div>

      {admin && (
        <div className="border-t border-slate-200 p-4">
          <div className="px-2">
            <p className="truncate text-sm font-semibold text-slate-900">{admin.fullName}</p>
            <p className="truncate text-xs text-slate-500">{admin.email}</p>
            <p className="mt-1.5 font-mono text-[11px] text-slate-600 truncate">
              {admin.roles.join(' · ')}
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="mt-4 w-full justify-start"
            onClick={handleLogout}
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </Button>
        </div>
      )}
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      <aside className="hidden w-64 shrink-0 border-r border-slate-200 bg-white lg:block">
        <div className="sticky top-0 h-screen">{renderSidebarNav()}</div>
      </aside>

      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-50 flex lg:hidden"
          >
            <div
              className="fixed inset-0 bg-slate-950/40"
              onClick={() => setMobileMenuOpen(false)}
              aria-hidden="true"
            />
            <motion.aside
              initial={{ x: -256 }}
              animate={{ x: 0 }}
              exit={{ x: -256 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="relative z-10 w-64 border-r border-slate-200 bg-white"
            >
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="absolute top-4 right-3 rounded-md p-1.5 text-slate-500 hover:bg-slate-100 cursor-pointer"
                aria-label="Close navigation menu"
              >
                <X className="h-5 w-5" />
              </button>
              {renderSidebarNav(() => setMobileMenuOpen(false))}
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 backdrop-blur-sm sm:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-md p-2 text-slate-600 hover:bg-slate-100 lg:hidden cursor-pointer"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="truncate text-sm font-medium text-slate-600">
              {activeBreadcrumb}
            </span>
          </div>

          {admin && (
            <div className="flex items-center gap-4 shrink-0">
              <div className="hidden text-right sm:block">
                <p className="text-xs font-semibold text-slate-900">{admin.fullName}</p>
                <p className="font-mono text-[11px] text-slate-500">
                  {admin.roles[0] || 'ADMIN'} · {admin.permissions.length} claims
                </p>
              </div>
              <Button variant="outline" size="sm" onClick={handleLogout}>
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </Button>
            </div>
          )}
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-8">
          <AnimatePresence mode="wait">
            <motion.div
              key={location.pathname}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            >
              <Outlet />
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
    </div>
  );
}
