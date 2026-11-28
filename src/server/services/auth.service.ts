import crypto from 'crypto';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { adminRoles, admins, refreshTokens, roles } from '../../db/schema.ts';
import { adminAuth } from '../../lib/firebase-admin.ts';
import {
  generateOpaqueRefreshToken,
  hashRefreshToken,
  REFRESH_TOKEN_TTL_DAYS,
  signAccessToken,
  verifyPassword,
} from '../utils/crypto.ts';
import { getHydratedAdminById, type HydratedAdminProfile } from './iam-query.service.ts';
import { ensureSeeded } from './seed.service.ts';

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;

export class AuthServiceError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface AuthSessionResult {
  accessToken: string;
  refreshToken: string;
  admin: HydratedAdminProfile;
}

interface SessionMetadata {
  userAgent?: string;
  ipAddress?: string;
}

async function createSessionForAdmin(
  adminId: string,
  meta: SessionMetadata,
  existingFamilyId?: string
): Promise<AuthSessionResult> {
  const profile = await getHydratedAdminById(adminId);
  if (!profile) {
    throw new AuthServiceError(401, 'PROFILE_NOT_FOUND', 'Administrator account not found.');
  }

  const accessToken = signAccessToken({
    sub: profile.id,
    email: profile.email,
    roles: profile.roles,
    permissions: profile.permissions,
  });

  const rawRefreshToken = generateOpaqueRefreshToken();
  const tokenHash = hashRefreshToken(rawRefreshToken);
  const familyId = existingFamilyId ?? crypto.randomUUID();
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);

  await db.insert(refreshTokens).values({
    adminId: profile.id,
    tokenHash,
    familyId,
    userAgent: meta.userAgent ?? 'Unknown Client',
    ipAddress: meta.ipAddress ?? '0.0.0.0',
    expiresAt,
  });

  return {
    accessToken,
    refreshToken: rawRefreshToken,
    admin: profile,
  };
}

export async function loginWithCredentials(
  email: string,
  password: string,
  meta: SessionMetadata
): Promise<AuthSessionResult> {
  await ensureSeeded();

  const normalizedEmail = email.trim().toLowerCase();
  const [adminRow] = await db
    .select()
    .from(admins)
    .where(eq(admins.email, normalizedEmail))
    .limit(1);

  if (!adminRow) {
    throw new AuthServiceError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
  }

  if (!adminRow.isActive) {
    throw new AuthServiceError(
      403,
      'ACCOUNT_INACTIVE',
      'Your administrator account is deactivated. Please contact a Super Admin.'
    );
  }

  if (adminRow.lockedUntil && adminRow.lockedUntil > new Date()) {
    const minutesRemaining = Math.max(
      1,
      Math.ceil((adminRow.lockedUntil.getTime() - Date.now()) / 60000)
    );
    throw new AuthServiceError(
      423,
      'ACCOUNT_LOCKED',
      `Account temporarily locked after repeated failed attempts. Retry in ${minutesRemaining} minute(s).`
    );
  }

  if (!adminRow.passwordHash) {
    throw new AuthServiceError(
      401,
      'SSO_ONLY_ACCOUNT',
      'This account uses Google Workspace SSO. Please sign in with Google.'
    );
  }

  const passwordValid = await verifyPassword(password, adminRow.passwordHash);
  if (!passwordValid) {
    const nextAttempts = adminRow.failedLoginAttempts + 1;
    const shouldLock = nextAttempts >= MAX_FAILED_ATTEMPTS;
    await db
      .update(admins)
      .set({
        failedLoginAttempts: nextAttempts,
        lockedUntil: shouldLock ? new Date(Date.now() + LOCKOUT_MINUTES * 60 * 1000) : null,
        updatedAt: new Date(),
      })
      .where(eq(admins.id, adminRow.id));

    if (shouldLock) {
      throw new AuthServiceError(
        423,
        'ACCOUNT_LOCKED',
        `Account locked for ${LOCKOUT_MINUTES} minutes due to ${MAX_FAILED_ATTEMPTS} consecutive failed login attempts.`
      );
    }

    throw new AuthServiceError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
  }

  await db
    .update(admins)
    .set({
      failedLoginAttempts: 0,
      lockedUntil: null,
      lastLoginAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(admins.id, adminRow.id));

  return createSessionForAdmin(adminRow.id, meta);
}

export async function loginWithFirebaseToken(
  idToken: string,
  meta: SessionMetadata
): Promise<AuthSessionResult> {
  await ensureSeeded();

  const decoded = await adminAuth.verifyIdToken(idToken);
  const email = (decoded.email || '').trim().toLowerCase();
  if (!email) {
    throw new AuthServiceError(400, 'MISSING_EMAIL', 'Google account did not supply an email address.');
  }

  const displayName = decoded.name || email.split('@')[0];

  // Look up by firebaseUid first, then email
  const existingByUid = await db
    .select()
    .from(admins)
    .where(eq(admins.firebaseUid, decoded.uid))
    .limit(1);

  let adminRow = existingByUid[0];

  if (!adminRow) {
    const existingByEmail = await db
      .select()
      .from(admins)
      .where(eq(admins.email, email))
      .limit(1);

    if (existingByEmail[0]) {
      const [updated] = await db
        .update(admins)
        .set({
          firebaseUid: decoded.uid,
          lastLoginAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(admins.id, existingByEmail[0].id))
        .returning();
      adminRow = updated;
    } else {
      const [inserted] = await db
        .insert(admins)
        .values({
          firebaseUid: decoded.uid,
          email,
          fullName: displayName,
          title: 'Workspace SSO Administrator',
          isActive: true,
          isMfaEnabled: true,
          lastLoginAt: new Date(),
        })
        .onConflictDoUpdate({
          target: admins.email,
          set: {
            firebaseUid: decoded.uid,
            lastLoginAt: new Date(),
            updatedAt: new Date(),
          },
        })
        .returning();
      adminRow = inserted;

      // Assign default FEST_MANAGER role for newly provisioned Workspace SSO admins
      const [managerRole] = await db
        .select()
        .from(roles)
        .where(eq(roles.name, 'FEST_MANAGER'))
        .limit(1);

      if (managerRole) {
        await db
          .insert(adminRoles)
          .values({
            adminId: adminRow.id,
            roleId: managerRole.id,
            assignedBy: adminRow.id,
          })
          .onConflictDoNothing();
      }
    }
  } else {
    await db
      .update(admins)
      .set({
        lastLoginAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(admins.id, adminRow.id));
  }

  if (!adminRow.isActive) {
    throw new AuthServiceError(
      403,
      'ACCOUNT_INACTIVE',
      'Your administrator account has been deactivated. Contact a Super Admin.'
    );
  }

  if (adminRow.lockedUntil && adminRow.lockedUntil > new Date()) {
    throw new AuthServiceError(423, 'ACCOUNT_LOCKED', 'Your account is temporarily locked.');
  }

  return createSessionForAdmin(adminRow.id, meta);
}

export async function rotateRefreshToken(
  rawRefreshToken: string,
  meta: SessionMetadata
): Promise<AuthSessionResult> {
  await ensureSeeded();

  const tokenHash = hashRefreshToken(rawRefreshToken);
  const [storedToken] = await db
    .select()
    .from(refreshTokens)
    .where(eq(refreshTokens.tokenHash, tokenHash))
    .limit(1);

  if (!storedToken) {
    throw new AuthServiceError(401, 'INVALID_REFRESH_TOKEN', 'Refresh session is invalid.');
  }

  // Reuse detection: if a previously rotated/revoked token is replayed, revoke the entire family
  if (storedToken.revokedAt !== null) {
    await db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(
        and(eq(refreshTokens.familyId, storedToken.familyId), isNull(refreshTokens.revokedAt))
      );

    throw new AuthServiceError(
      401,
      'TOKEN_REUSE_DETECTED',
      'Refresh token reuse detected. Session family has been revoked for security.'
    );
  }

  if (storedToken.expiresAt <= new Date()) {
    await db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(eq(refreshTokens.id, storedToken.id));
    throw new AuthServiceError(401, 'REFRESH_TOKEN_EXPIRED', 'Session expired. Please sign in again.');
  }

  const [adminRow] = await db
    .select()
    .from(admins)
    .where(eq(admins.id, storedToken.adminId))
    .limit(1);

  if (!adminRow || !adminRow.isActive) {
    throw new AuthServiceError(403, 'ACCOUNT_INACTIVE', 'Administrator account is inactive.');
  }

  const profile = await getHydratedAdminById(adminRow.id);
  if (!profile) {
    throw new AuthServiceError(401, 'PROFILE_NOT_FOUND', 'Administrator profile unavailable.');
  }

  const newRawRefreshToken = generateOpaqueRefreshToken();
  const newTokenHash = hashRefreshToken(newRawRefreshToken);
  const newTokenId = crypto.randomUUID();
  const newExpiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);

  await db.transaction(async (tx) => {
    await tx
      .update(refreshTokens)
      .set({
        revokedAt: new Date(),
        replacedByTokenId: newTokenId,
      })
      .where(eq(refreshTokens.id, storedToken.id));

    await tx.insert(refreshTokens).values({
      id: newTokenId,
      adminId: adminRow.id,
      tokenHash: newTokenHash,
      familyId: storedToken.familyId,
      userAgent: meta.userAgent ?? storedToken.userAgent,
      ipAddress: meta.ipAddress ?? storedToken.ipAddress,
      expiresAt: newExpiresAt,
    });
  });

  const accessToken = signAccessToken({
    sub: profile.id,
    email: profile.email,
    roles: profile.roles,
    permissions: profile.permissions,
  });

  return {
    accessToken,
    refreshToken: newRawRefreshToken,
    admin: profile,
  };
}

export async function revokeRefreshToken(rawRefreshToken: string): Promise<void> {
  if (!rawRefreshToken) return;
  const tokenHash = hashRefreshToken(rawRefreshToken);

  const [stored] = await db
    .select()
    .from(refreshTokens)
    .where(eq(refreshTokens.tokenHash, tokenHash))
    .limit(1);

  if (stored) {
    await db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(eq(refreshTokens.familyId, stored.familyId));
  }
}

export async function getSessionsForAdmin(adminId: string) {
  const rows = await db
    .select({
      id: refreshTokens.id,
      familyId: refreshTokens.familyId,
      userAgent: refreshTokens.userAgent,
      ipAddress: refreshTokens.ipAddress,
      expiresAt: refreshTokens.expiresAt,
      revokedAt: refreshTokens.revokedAt,
      createdAt: refreshTokens.createdAt,
    })
    .from(refreshTokens)
    .where(eq(refreshTokens.adminId, adminId))
    .orderBy(desc(refreshTokens.createdAt))
    .limit(20);

  return rows.map((row) => ({
    id: row.id,
    familyId: row.familyId,
    userAgent: row.userAgent || 'Unknown Client',
    ipAddress: row.ipAddress || '0.0.0.0',
    expiresAt: row.expiresAt.toISOString(),
    revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    isActive: row.revokedAt === null && row.expiresAt > new Date(),
  }));
}

export async function revokeSessionById(adminId: string, sessionId: string): Promise<boolean> {
  const [target] = await db
    .select()
    .from(refreshTokens)
    .where(and(eq(refreshTokens.id, sessionId), eq(refreshTokens.adminId, adminId)))
    .limit(1);

  if (!target) {
    return false;
  }

  await db
    .update(refreshTokens)
    .set({ revokedAt: new Date() })
    .where(eq(refreshTokens.familyId, target.familyId));

  return true;
}
