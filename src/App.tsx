import { MotionConfig } from 'motion/react';
import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppLayout } from './components/layout/AppLayout.tsx';
import { AuditLogsPage } from './features/audit/AuditLogsPage.tsx';
import { useAuthStore } from './features/auth/auth.store.ts';
import { LoginPage } from './features/auth/LoginPage.tsx';
import { ProtectedRoute, RoleGuard } from './features/auth/ProtectedRoute.tsx';
import { SessionsPanel } from './features/auth/SessionsPanel.tsx';
import { UnauthorizedPage } from './features/auth/UnauthorizedPage.tsx';
import { BudgetApprovalsPage } from './features/fests/BudgetApprovalsPage.tsx';
import { FestsPage } from './features/fests/FestsPage.tsx';
import { usePortalAuthStore } from './features/portal/portal.store.ts';
import { PortalHomePage } from './features/portal/PortalHomePage.tsx';
import { PortalProtectedRoute } from './features/portal/PortalProtectedRoute.tsx';
import { AdminsPage } from './features/rbac/AdminsPage.tsx';
import { RolesMatrixPage } from './features/rbac/RolesMatrixPage.tsx';
import { UserApprovalsPage } from './features/rbac/UserApprovalsPage.tsx';
import { ShiftsPage } from './features/shifts/ShiftsPage.tsx';

export default function App() {
  const initializeSession = useAuthStore((s) => s.initializeSession);
  const admin = useAuthStore((s) => s.admin);

  const initializePortalSession = usePortalAuthStore((s) => s.initializePortalSession);
  const portalUser = usePortalAuthStore((s) => s.user);

  useEffect(() => {
    void initializeSession();
    void initializePortalSession();
  }, [initializeSession, initializePortalSession]);

  const defaultHome = admin ? '/fests' : portalUser ? '/portal' : '/login';

  return (
    <MotionConfig reducedMotion="user">
      <BrowserRouter>
        <Routes>
          <Route
            path="/login"
            element={
              admin ? (
                <Navigate to="/fests" replace />
              ) : portalUser ? (
                <Navigate to="/portal" replace />
              ) : (
                <LoginPage />
              )
            }
          />

          {/* Approved Participant & Volunteer Portal */}
          <Route
            path="/portal"
            element={
              <PortalProtectedRoute>
                <PortalHomePage />
              </PortalProtectedRoute>
            }
          />

          {/* Enterprise Administrator IAM Console */}
          <Route
            element={
              <ProtectedRoute>
                <AppLayout />
              </ProtectedRoute>
            }
          >
            <Route
              path="/fests"
              element={
                <RoleGuard requiredPermissions={['fest:read']}>
                  <FestsPage />
                </RoleGuard>
              }
            />
            <Route
              path="/fests/budgets"
              element={
                <RoleGuard requiredPermissions={['budget:approve']}>
                  <BudgetApprovalsPage />
                </RoleGuard>
              }
            />
            <Route
              path="/shifts"
              element={
                <RoleGuard requiredPermissions={['shift:manage']}>
                  <ShiftsPage />
                </RoleGuard>
              }
            />
            <Route
              path="/rbac/approvals"
              element={
                <RoleGuard requiredPermissions={['user:approve']}>
                  <UserApprovalsPage />
                </RoleGuard>
              }
            />
            <Route
              path="/rbac/admins"
              element={
                <RoleGuard requiredPermissions={['admin:read']}>
                  <AdminsPage />
                </RoleGuard>
              }
            />
            <Route
              path="/rbac/roles"
              element={
                <RoleGuard requiredPermissions={['role:manage']}>
                  <RolesMatrixPage />
                </RoleGuard>
              }
            />
            <Route
              path="/audit"
              element={
                <RoleGuard requiredPermissions={['audit:read']}>
                  <AuditLogsPage />
                </RoleGuard>
              }
            />
            <Route path="/sessions" element={<SessionsPanel />} />
            <Route path="/unauthorized" element={<UnauthorizedPage />} />
          </Route>

          <Route path="/" element={<Navigate to={defaultHome} replace />} />
          <Route path="*" element={<Navigate to={defaultHome} replace />} />
        </Routes>
      </BrowserRouter>
    </MotionConfig>
  );
}
