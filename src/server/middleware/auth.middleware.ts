import type { NextFunction, Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { admins } from '../../db/schema.ts';
import { ensureSeeded } from '../services/seed.service.ts';
import { getHydratedAdminById, type HydratedAdminProfile } from '../services/iam-query.service.ts';
import { verifyAccessToken } from '../utils/crypto.ts';

export interface AuthenticatedRequest extends Request {
  admin?: HydratedAdminProfile;
}

export const verifyJWT = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    await ensureSeeded();

    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({
        code: 'MISSING_TOKEN',
        error: 'Authentication required. Bearer access token missing.',
      });
      return;
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      res.status(401).json({
        code: 'INVALID_TOKEN',
        error: 'Access token is empty or malformed.',
      });
      return;
    }

    const decoded = verifyAccessToken(token);

    // Confirm real-time account status & fetch fresh permissions from PostgreSQL
    const [adminRow] = await db
      .select({
        id: admins.id,
        isActive: admins.isActive,
        lockedUntil: admins.lockedUntil,
      })
      .from(admins)
      .where(eq(admins.id, decoded.sub))
      .limit(1);

    if (!adminRow) {
      res.status(401).json({
        code: 'ACCOUNT_NOT_FOUND',
        error: 'Administrator identity no longer exists.',
      });
      return;
    }

    if (!adminRow.isActive) {
      res.status(403).json({
        code: 'ACCOUNT_INACTIVE',
        error: 'This administrator account has been deactivated.',
      });
      return;
    }

    if (adminRow.lockedUntil && adminRow.lockedUntil > new Date()) {
      res.status(423).json({
        code: 'ACCOUNT_LOCKED',
        error: 'This administrator account is temporarily locked.',
      });
      return;
    }

    const hydratedAdmin = await getHydratedAdminById(adminRow.id);
    if (!hydratedAdmin) {
      res.status(401).json({
        code: 'PROFILE_UNAVAILABLE',
        error: 'Unable to load administrator permissions.',
      });
      return;
    }

    req.admin = hydratedAdmin;
    next();
  } catch (error) {
    res.status(401).json({
      code: 'TOKEN_EXPIRED_OR_INVALID',
      error: 'Access token is invalid or has expired.',
    });
  }
};

export const requirePermission = (
  requiredPermissions: string[],
  mode: 'ALL' | 'ANY' = 'ALL'
) => {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.admin) {
      res.status(401).json({
        code: 'UNAUTHENTICATED',
        error: 'Authentication context missing.',
      });
      return;
    }

    const adminPerms = new Set(req.admin.permissions);
    const hasAccess =
      mode === 'ALL'
        ? requiredPermissions.every((perm) => adminPerms.has(perm))
        : requiredPermissions.some((perm) => adminPerms.has(perm));

    if (!hasAccess) {
      res.status(403).json({
        code: 'FORBIDDEN',
        error: 'You do not have the required permissions to access this resource.',
        requiredPermissions,
      });
      return;
    }

    next();
  };
};
