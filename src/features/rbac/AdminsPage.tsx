import {
  Ban,
  CheckCircle2,
  LockOpen,
  ShieldCheck,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Button } from '../../components/ui/button.tsx';
import { formatDateTime } from '../../lib/utils.ts';
import { apiClient } from '../auth/api-client.ts';
import { useAuthStore } from '../auth/auth.store.ts';
import { CreateAdminModal } from './CreateAdminModal.tsx';
import { AdminAccountRecord, RoleItem } from './types.ts';

export function AdminsPage() {
  const currentAdmin = useAuthStore((s) => s.admin);
  const hasPermission = useAuthStore((s) => s.hasPermission);

  const canCreate = hasPermission('admin:create');
  const canUpdate = hasPermission('admin:update');
  const canDelete = hasPermission('admin:delete');

  const [adminsList, setAdminsList] = useState<AdminAccountRecord[]>([]);
  const [roles, setRoles] = useState<RoleItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [adminsRes, rolesRes] = await Promise.all([
        apiClient.get<{ admins: AdminAccountRecord[] }>('/rbac/admins'),
        apiClient.get<{ roles: RoleItem[] }>('/rbac/roles'),
      ]);
      setAdminsList(adminsRes.data.admins);
      setRoles(rolesRes.data.roles);
    } catch {
      setError('Unable to load administrator directory.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleToggleActive = async (adm: AdminAccountRecord) => {
    setError(null);
    try {
      await apiClient.patch(`/rbac/admins/${adm.id}`, { isActive: !adm.isActive });
      await loadData();
    } catch {
      setError('Unable to update administrator activation state.');
    }
  };

  const handleToggleMfa = async (adm: AdminAccountRecord) => {
    setError(null);
    try {
      await apiClient.patch(`/rbac/admins/${adm.id}`, { isMfaEnabled: !adm.isMfaEnabled });
      await loadData();
    } catch {
      setError('Unable to update MFA flag.');
    }
  };

  const handleUnlock = async (adm: AdminAccountRecord) => {
    setError(null);
    try {
      await apiClient.patch(`/rbac/admins/${adm.id}`, { unlockAccount: true });
      await loadData();
    } catch {
      setError('Unable to clear account lockout.');
    }
  };

  const handleToggleRole = async (adm: AdminAccountRecord, roleId: string) => {
    setError(null);
    const exists = adm.roleIds.includes(roleId);
    const nextRoleIds = exists
      ? adm.roleIds.filter((id) => id !== roleId)
      : [...adm.roleIds, roleId];

    if (nextRoleIds.length === 0) {
      setError('Every administrator must retain at least one assigned role.');
      return;
    }

    try {
      await apiClient.patch(`/rbac/admins/${adm.id}`, { roleIds: nextRoleIds });
      await loadData();
    } catch {
      setError('Failed to update role assignments.');
    }
  };

  const handleDeleteAdmin = async (adm: AdminAccountRecord) => {
    setError(null);
    try {
      await apiClient.delete(`/rbac/admins/${adm.id}`);
      setAdminsList((prev) => prev.filter((item) => item.id !== adm.id));
    } catch {
      setError('Failed to delete administrator account.');
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Administrator Identities
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Manage account activation, MFA posture, multi-role bindings, and lockout recovery.
          </p>
        </div>

        {canCreate && (
          <Button onClick={() => setModalOpen(true)}>
            <UserPlus className="h-4 w-4" />
            Provision Admin
          </Button>
        )}
      </div>

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}

      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        {loading ? (
          <div className="space-y-3 p-6">
            {[1, 2, 3].map((idx) => (
              <div key={idx} className="h-14 animate-pulse rounded bg-slate-100" />
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-6 py-3">Administrator</th>
                  <th className="px-6 py-3">Status</th>
                  <th className="px-6 py-3">MFA</th>
                  <th className="px-6 py-3">Assigned Roles</th>
                  <th className="px-6 py-3">Last Login</th>
                  {(canUpdate || canDelete) && <th className="px-6 py-3 text-right">Controls</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {adminsList.map((adm) => {
                  const isSelf = adm.id === currentAdmin?.id;
                  const isLocked = Boolean(adm.lockedUntil && new Date(adm.lockedUntil) > new Date());

                  return (
                    <tr key={adm.id} className="hover:bg-slate-50/70">
                      <td className="px-6 py-4">
                        <p className="font-semibold text-slate-900">
                          {adm.fullName}
                          {isSelf && (
                            <span className="ml-2 font-mono text-[11px] font-normal text-slate-500">
                              (You)
                            </span>
                          )}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {adm.title} · {adm.email}
                        </p>
                      </td>

                      <td className="px-6 py-4 whitespace-nowrap">
                        {!adm.isActive ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700">
                            <Ban className="h-3.5 w-3.5" />
                            Inactive
                          </span>
                        ) : isLocked ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700">
                            Locked ({adm.failedLoginAttempts} fails)
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Active
                          </span>
                        )}
                      </td>

                      <td className="px-6 py-4 whitespace-nowrap">
                        {canUpdate ? (
                          <button
                            type="button"
                            onClick={() => handleToggleMfa(adm)}
                            className={`inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer ${
                              adm.isMfaEnabled ? 'text-slate-900' : 'text-slate-400 hover:text-slate-700'
                            }`}
                          >
                            <ShieldCheck className="h-3.5 w-3.5" />
                            {adm.isMfaEnabled ? 'Enabled' : 'Disabled'}
                          </button>
                        ) : (
                          <span className="text-xs text-slate-600">
                            {adm.isMfaEnabled ? 'Enabled' : 'Disabled'}
                          </span>
                        )}
                      </td>

                      <td className="px-6 py-4">
                        {canUpdate ? (
                          <div className="flex flex-wrap gap-1.5">
                            {roles.map((role) => {
                              const active = adm.roleIds.includes(role.id);
                              return (
                                <button
                                  key={role.id}
                                  type="button"
                                  onClick={() => handleToggleRole(adm, role.id)}
                                  className={`rounded border px-2 py-0.5 font-mono text-[11px] transition-colors cursor-pointer ${
                                    active
                                      ? 'border-slate-900 bg-slate-900 text-white'
                                      : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300 hover:text-slate-800'
                                  }`}
                                >
                                  {role.name}
                                </button>
                              );
                            })}
                          </div>
                        ) : (
                          <span className="font-mono text-xs text-slate-700">
                            {adm.roles.join(', ')}
                          </span>
                        )}
                      </td>

                      <td className="px-6 py-4 font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                        {formatDateTime(adm.lastLoginAt)}
                      </td>

                      {(canUpdate || canDelete) && (
                        <td className="px-6 py-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            {canUpdate && isLocked && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handleUnlock(adm)}
                              >
                                <LockOpen className="h-3.5 w-3.5" />
                                Unlock
                              </Button>
                            )}
                            {canUpdate && (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={isSelf}
                                onClick={() => handleToggleActive(adm)}
                              >
                                {adm.isActive ? 'Deactivate' : 'Activate'}
                              </Button>
                            )}
                            {canDelete && (
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={isSelf}
                                onClick={() => handleDeleteAdmin(adm)}
                                className="text-red-600 hover:bg-red-50 hover:text-red-700"
                                aria-label={`Delete ${adm.fullName}`}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <CreateAdminModal
        open={modalOpen}
        onOpenChange={setModalOpen}
        roles={roles}
        onProvisioned={loadData}
      />
    </div>
  );
}
