import { Check, Lock } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { apiClient } from '../auth/api-client.ts';
import { useAuthStore } from '../auth/auth.store.ts';
import { PermissionItem, RoleItem } from './types.ts';

export function RolesMatrixPage() {
  const refreshProfile = useAuthStore((s) => s.refreshProfile);

  const [roles, setRoles] = useState<RoleItem[]>([]);
  const [permissionsList, setPermissionsList] = useState<PermissionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingRoleId, setSavingRoleId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadMatrix = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [rolesRes, permsRes] = await Promise.all([
        apiClient.get<{ roles: RoleItem[] }>('/rbac/roles'),
        apiClient.get<{ permissions: PermissionItem[] }>('/rbac/permissions'),
      ]);
      setRoles(rolesRes.data.roles);
      setPermissionsList(permsRes.data.permissions);
    } catch {
      setError('Unable to load RBAC permission matrix.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMatrix();
  }, [loadMatrix]);

  const handleTogglePermission = async (role: RoleItem, permissionId: string) => {
    if (role.name === 'SUPER_ADMIN') return;
    setSavingRoleId(role.id);
    setMessage(null);
    setError(null);

    const hasPerm = role.permissionIds.includes(permissionId);
    const nextPermissionIds = hasPerm
      ? role.permissionIds.filter((id) => id !== permissionId)
      : [...role.permissionIds, permissionId];

    try {
      await apiClient.put(`/rbac/roles/${role.id}/permissions`, {
        permissionIds: nextPermissionIds,
      });
      setRoles((prev) =>
        prev.map((r) => (r.id === role.id ? { ...r, permissionIds: nextPermissionIds } : r))
      );
      setMessage(`Updated permission mapping for ${role.name} in PostgreSQL.`);
      await refreshProfile();
    } catch {
      setError(`Failed to update permissions for ${role.name}.`);
    } finally {
      setSavingRoleId(null);
    }
  };

  return (
    <div className="space-y-8">
      <div className="border-b border-slate-200 pb-6">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          RBAC Roles & Permission Matrix
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Configure many-to-many bindings in <code className="font-mono text-xs">role_permissions</code>.
          Changes immediately enforce API middleware authorization.
        </p>
      </div>

      {message && (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {message}
        </div>
      )}

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Role Summary Strip */}
      <div className="grid gap-4 md:grid-cols-3">
        {roles.map((role) => (
          <div key={role.id} className="rounded-lg border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between gap-2">
              <code className="font-mono text-sm font-semibold text-slate-900">{role.name}</code>
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                {role.memberCount} {role.memberCount === 1 ? 'admin' : 'admins'}
              </span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-600">{role.description}</p>
            <p className="mt-3 font-mono text-[11px] text-slate-400 tabular-nums">
              {role.permissionIds.length} / {permissionsList.length} permissions enabled
            </p>
          </div>
        ))}
      </div>

      {/* Permission Matrix Table */}
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        {loading ? (
          <div className="space-y-3 p-6">
            {[1, 2, 3, 4].map((idx) => (
              <div key={idx} className="h-10 animate-pulse rounded bg-slate-100" />
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-6 py-3">Permission Code</th>
                  <th className="px-6 py-3">Module</th>
                  <th className="px-6 py-3">Capability Description</th>
                  {roles.map((role) => (
                    <th key={role.id} className="px-6 py-3 text-center font-mono">
                      {role.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {permissionsList.map((perm) => (
                  <tr key={perm.id} className="hover:bg-slate-50/70">
                    <td className="px-6 py-3 font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                      {perm.code}
                    </td>
                    <td className="px-6 py-3 text-xs capitalize text-slate-500 whitespace-nowrap">
                      {perm.module}
                    </td>
                    <td className="px-6 py-3 text-xs text-slate-600">{perm.description}</td>
                    {roles.map((role) => {
                      const enabled = role.permissionIds.includes(perm.id);
                      const locked = role.name === 'SUPER_ADMIN';
                      return (
                        <td key={role.id} className="px-6 py-3 text-center">
                          <button
                            type="button"
                            disabled={locked || savingRoleId === role.id}
                            onClick={() => handleTogglePermission(role, perm.id)}
                            aria-label={`${enabled ? 'Disable' : 'Enable'} ${perm.code} for ${role.name}`}
                            className={`inline-flex h-7 w-7 items-center justify-center rounded border transition-colors ${
                              locked
                                ? 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-500'
                                : enabled
                                  ? 'cursor-pointer border-slate-900 bg-slate-900 text-white hover:bg-slate-800'
                                  : 'cursor-pointer border-slate-200 bg-white text-transparent hover:border-slate-400'
                            }`}
                          >
                            {locked ? <Lock className="h-3.5 w-3.5" /> : <Check className="h-4 w-4" />}
                          </button>
                        </td>
                      );
                    })}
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
