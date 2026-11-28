export interface AdminProfile {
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

export interface AuthResponse {
  accessToken: string;
  admin: AdminProfile;
}

export interface AdminSessionRecord {
  id: string;
  familyId: string;
  userAgent: string;
  ipAddress: string;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
  isActive: boolean;
}

export interface AuthApiError {
  code?: string;
  error: string;
  requiredPermissions?: string[];
}
