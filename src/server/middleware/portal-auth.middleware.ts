import type { NextFunction, Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { users } from '../../db/schema.ts';
import { ensureSeeded } from '../services/seed.service.ts';
import { verifyPortalAccessToken } from '../utils/crypto.ts';

export interface PortalUserProfile {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  organization: string;
  userType: 'PARTICIPANT' | 'VOLUNTEER' | 'JUDGE';
  volunteerTrack: string | null;
  motivation: string | null;
  approvalStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
  lastLoginAt: string | null;
  createdAt: string;
}

export interface PortalAuthenticatedRequest extends Request {
  portalUser?: PortalUserProfile;
}

export const verifyPortalUserJWT = async (
  req: PortalAuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    await ensureSeeded();

    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({
        code: 'MISSING_TOKEN',
        error: 'Authentication required. Please sign in to continue.',
      });
      return;
    }

    const token = authHeader.slice('Bearer '.length).trim();
    const decoded = verifyPortalAccessToken(token);

    const [userRow] = await db
      .select()
      .from(users)
      .where(eq(users.id, decoded.sub))
      .limit(1);

    if (!userRow) {
      res.status(401).json({
        code: 'ACCOUNT_NOT_FOUND',
        error: 'User account no longer exists.',
      });
      return;
    }

    if (userRow.approvalStatus === 'PENDING') {
      res.status(403).json({
        code: 'APPROVAL_PENDING',
        error: 'Your account is awaiting administrator approval.',
      });
      return;
    }

    if (userRow.approvalStatus === 'REJECTED') {
      res.status(403).json({
        code: 'APPROVAL_REJECTED',
        error: userRow.rejectionReason || 'Your registration was declined by an administrator.',
      });
      return;
    }

    req.portalUser = {
      id: userRow.id,
      email: userRow.email,
      fullName: userRow.fullName,
      phone: userRow.phone,
      organization: userRow.organization,
      userType: userRow.userType as 'PARTICIPANT' | 'VOLUNTEER' | 'JUDGE',
      volunteerTrack: userRow.volunteerTrack,
      motivation: userRow.motivation,
      approvalStatus: userRow.approvalStatus as 'PENDING' | 'APPROVED' | 'REJECTED',
      lastLoginAt: userRow.lastLoginAt ? userRow.lastLoginAt.toISOString() : null,
      createdAt: userRow.createdAt.toISOString(),
    };

    next();
  } catch {
    res.status(401).json({
      code: 'TOKEN_EXPIRED_OR_INVALID',
      error: 'Session is invalid or expired.',
    });
  }
};
