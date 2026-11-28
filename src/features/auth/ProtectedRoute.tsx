import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuthStore } from './auth.store.ts';
import { UnauthorizedPage } from './UnauthorizedPage.tsx';

interface ProtectedRouteProps {
  children: React.ReactNode;
}

export function ProtectedRoute({ children }: ProtectedRouteProps) {
  const location = useLocation();
  const admin = useAuthStore((s) => s.admin);
  const accessToken = useAuthStore((s) => s.accessToken);
  const isInitialized = useAuthStore((s) => s.isInitialized);

  if (!isInitialized) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="flex flex-col items-center gap-3">
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-slate-300 border-t-slate-900" />
          <p className="text-sm text-slate-600">Verifying administrator session...</p>
        </div>
      </div>
    );
  }

  if (!admin || !accessToken) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }

  return <>{children}</>;
}

interface RoleGuardProps {
  children: React.ReactNode;
  requiredPermissions?: string[];
  requiredRoles?: string[];
  mode?: 'ALL' | 'ANY';
  fallback?: React.ReactNode;
}

export function RoleGuard({
  children,
  requiredPermissions = [],
  requiredRoles = [],
  mode = 'ALL',
  fallback,
}: RoleGuardProps) {
  const admin = useAuthStore((s) => s.admin);

  if (!admin) {
    return <Navigate to="/login" replace />;
  }

  const permsOk =
    requiredPermissions.length === 0 ||
    (mode === 'ALL'
      ? requiredPermissions.every((p) => admin.permissions.includes(p))
      : requiredPermissions.some((p) => admin.permissions.includes(p)));

  const rolesOk =
    requiredRoles.length === 0 ||
    (mode === 'ALL'
      ? requiredRoles.every((r) => admin.roles.includes(r))
      : requiredRoles.some((r) => admin.roles.includes(r)));

  if (!permsOk || !rolesOk) {
    return fallback ? (
      <>{fallback}</>
    ) : (
      <UnauthorizedPage requiredPermissions={requiredPermissions} />
    );
  }

  return <>{children}</>;
}
