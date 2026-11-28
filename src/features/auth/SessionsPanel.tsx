import { RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Button } from '../../components/ui/button.tsx';
import { formatDateTime } from '../../lib/utils.ts';
import { apiClient } from './api-client.ts';
import { useAuthStore } from './auth.store.ts';
import { AdminSessionRecord, AuthResponse } from './types.ts';

export function SessionsPanel() {
  const admin = useAuthStore((s) => s.admin);
  const setSession = useAuthStore((s) => s.setSession);

  const [sessions, setSessions] = useState<AdminSessionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [rotating, setRotating] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadSessions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.get<{ sessions: AdminSessionRecord[] }>('/auth/sessions');
      setSessions(res.data.sessions);
    } catch {
      setError('Unable to load active refresh token sessions.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  const handleRotateToken = async () => {
    setRotating(true);
    setBanner(null);
    setError(null);
    try {
      const res = await apiClient.post<AuthResponse>('/auth/refresh', {});
      setSession(res.data.accessToken, res.data.admin);
      setBanner('Access JWT re-issued and HttpOnly refresh token rotated in PostgreSQL.');
      await loadSessions();
    } catch {
      setError('Token rotation failed. Your session may have been revoked.');
    } finally {
      setRotating(false);
    }
  };

  const handleRevoke = async (sessionId: string) => {
    try {
      await apiClient.delete(`/auth/sessions/${sessionId}`);
      setBanner('Refresh token family revoked.');
      await loadSessions();
    } catch {
      setError('Failed to revoke target session.');
    }
  };

  if (!admin) return null;

  return (
    <div className="space-y-8">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Session Security & Token Claims
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Inspect active HttpOnly refresh token families, test rotation, and review flattened
            authorization claims.
          </p>
        </div>
        <Button onClick={handleRotateToken} disabled={rotating}>
          <RefreshCw className={`h-4 w-4 ${rotating ? 'animate-spin' : ''}`} />
          {rotating ? 'Rotating Token...' : 'Rotate Refresh Token'}
        </Button>
      </div>

      {banner && (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {banner}
        </div>
      )}

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Identity & Permission Claims Summary */}
      <div className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">{admin.fullName}</h2>
            <p className="mt-0.5 text-sm text-slate-500">
              {admin.title} · {admin.email}
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs text-slate-600">
            <span className="flex items-center gap-1.5 font-medium text-emerald-700">
              <ShieldCheck className="h-4 w-4" />
              {admin.isMfaEnabled ? 'MFA Enforced' : 'Standard Auth'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              Last login: {formatDateTime(admin.lastLoginAt)}
            </span>
          </div>
        </div>

        <div className="mt-5 grid gap-6 md:grid-cols-2">
          <div>
            <p className="text-xs font-medium text-slate-500">Assigned Roles</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {admin.roles.map((role) => (
                <code
                  key={role}
                  className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-xs font-medium text-slate-900"
                >
                  {role}
                </code>
              ))}
            </div>
          </div>

          <div>
            <p className="text-xs font-medium text-slate-500">
              Flattened Permission Claims ({admin.permissions.length})
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {admin.permissions.map((perm) => (
                <code
                  key={perm}
                  className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-xs text-slate-700"
                >
                  {perm}
                </code>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Refresh Token Rotation Audit Table */}
      <div className="rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-6 py-4">
          <h2 className="text-base font-semibold text-slate-900">Refresh Token Ledger</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            SHA-256 hashed refresh tokens bound to family IDs. Revoked entries represent rotated
            generations.
          </p>
        </div>

        {loading ? (
          <div className="space-y-3 p-6">
            {[1, 2, 3].map((row) => (
              <div key={row} className="h-10 animate-pulse rounded bg-slate-100" />
            ))}
          </div>
        ) : sessions.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No refresh token sessions recorded.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-6 py-3">Status</th>
                  <th className="px-6 py-3">Token Family</th>
                  <th className="px-6 py-3">Client / User Agent</th>
                  <th className="px-6 py-3">Issued</th>
                  <th className="px-6 py-3">Expires</th>
                  <th className="px-6 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sessions.map((session) => (
                  <tr key={session.id} className="hover:bg-slate-50/70">
                    <td className="px-6 py-3 whitespace-nowrap">
                      {session.isActive ? (
                        <span className="text-xs font-medium text-emerald-700">Active</span>
                      ) : (
                        <span className="text-xs font-medium text-slate-400">
                          {session.revokedAt ? 'Rotated / Revoked' : 'Expired'}
                        </span>
                      )}
                    </td>
                    <td className="px-6 py-3 font-mono text-xs text-slate-700 tabular-nums">
                      {session.familyId.slice(0, 8)}
                    </td>
                    <td className="max-w-xs truncate px-6 py-3 text-xs text-slate-600">
                      {session.userAgent}
                    </td>
                    <td className="px-6 py-3 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {formatDateTime(session.createdAt)}
                    </td>
                    <td className="px-6 py-3 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {formatDateTime(session.expiresAt)}
                    </td>
                    <td className="px-6 py-3 text-right whitespace-nowrap">
                      {session.isActive ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleRevoke(session.id)}
                          className="text-red-600 hover:bg-red-50 hover:text-red-700"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Revoke
                        </Button>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
