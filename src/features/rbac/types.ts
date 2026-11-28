export interface PermissionItem {
  id: string;
  code: string;
  module: string;
  description: string;
}

export interface RoleItem {
  id: string;
  name: string;
  description: string;
  isSystem: boolean;
  permissionIds: string[];
  permissionCodes: string[];
  memberCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminAccountRecord {
  id: string;
  email: string;
  fullName: string;
  title: string;
  isActive: boolean;
  isMfaEnabled: boolean;
  failedLoginAttempts: number;
  lockedUntil: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  roleIds: string[];
  roles: string[];
}
