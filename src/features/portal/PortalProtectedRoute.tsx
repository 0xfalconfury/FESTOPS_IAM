import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { usePortalAuthStore } from './portal.store.ts';

export function PortalProtectedRoute({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const user = usePortalAuthStore((s) => s.user);
  const accessToken = usePortalAuthStore((s) => s.portalAccessToken);
  const isInitialized = usePortalAuthStore((s) => s.isInitialized);

  if (!isInitialized) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="flex flex-col items-center gap-3">
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-slate-300 border-t-slate-900" />
          <p className="text-sm text-slate-600">Checking approval credentials...</p>
        </div>
      </div>
    );
  }

  if (!user || !accessToken || user.approvalStatus !== 'APPROVED') {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }

  return <>{children}</>;
}
