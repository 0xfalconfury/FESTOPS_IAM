import { eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { adminRoles, admins, permissions, rolePermissions, roles } from '../../db/schema.ts';

export interface HydratedAdminProfile {
  id: string;
  email: string;
  fullName: string;
  title: string;
  isActive: boolean;
  isMfaEnabled: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  roles: string[];
  permissions: string[];
}

export async function getHydratedAdminById(adminId: string): Promise<HydratedAdminProfile | null> {
  try {
    const adminRows = await db
      .select({
        id: admins.id,
        email: admins.email,
        fullName: admins.fullName,
        title: admins.title,
        isActive: admins.isActive,
        isMfaEnabled: admins.isMfaEnabled,
        lastLoginAt: admins.lastLoginAt,
        createdAt: admins.createdAt,
      })
      .from(admins)
      .where(eq(admins.id, adminId))
      .limit(1);

    if (adminRows.length === 0) {
      return null;
    }

    const admin = adminRows[0];

    const roleRows = await db
      .select({
        roleId: roles.id,
        roleName: roles.name,
      })
      .from(adminRoles)
      .innerJoin(roles, eq(adminRoles.roleId, roles.id))
      .where(eq(adminRoles.adminId, adminId));

    const permissionRows = await db
      .select({
        code: permissions.code,
      })
      .from(adminRoles)
      .innerJoin(rolePermissions, eq(adminRoles.roleId, rolePermissions.roleId))
      .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
      .where(eq(adminRoles.adminId, adminId));

    const uniqueRoles = Array.from(new Set(roleRows.map((r) => r.roleName)));
    const uniquePermissions = Array.from(new Set(permissionRows.map((p) => p.code))).sort();

    return {
      id: admin.id,
      email: admin.email,
      fullName: admin.fullName,
      title: admin.title,
      isActive: admin.isActive,
      isMfaEnabled: admin.isMfaEnabled,
      lastLoginAt: admin.lastLoginAt ? admin.lastLoginAt.toISOString() : null,
      createdAt: admin.createdAt.toISOString(),
      roles: uniqueRoles,
      permissions: uniquePermissions,
    };
  } catch (error) {
    console.error('Failed to hydrate admin profile:', error);
    throw new Error('Failed to retrieve administrator profile.', { cause: error });
  }
}
