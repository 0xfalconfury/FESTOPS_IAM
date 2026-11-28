import type { Request, Response } from 'express';
import { z } from 'zod';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.ts';
import { extractAuditRequestMeta, recordAuditEvent } from '../services/audit.service.ts';
import {
  AuthServiceError,
  getSessionsForAdmin,
  loginWithCredentials,
  loginWithFirebaseToken,
  revokeRefreshToken,
  revokeSessionById,
  rotateRefreshToken,
} from '../services/auth.service.ts';
import { REFRESH_TOKEN_TTL_DAYS } from '../utils/crypto.ts';

const REFRESH_COOKIE_NAME = 'festops_refresh_token';

const loginSchema = z.object({
  email: z.string().email('Enter a valid work email address.'),
  password: z.string().min(6, 'Password must be at least 6 characters.'),
});

const firebaseSsoSchema = z.object({
  idToken: z.string().min(10, 'Firebase ID token is required.'),
});

function getCookieOptions(req: Request) {
  const isHttps =
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https' ||
    process.env.NODE_ENV === 'production';

  return {
    httpOnly: true,
    secure: isHttps,
    sameSite: (isHttps ? 'none' : 'lax') as 'none' | 'lax',
    path: '/api/auth',
    maxAge: REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
  };
}

function extractClientMeta(req: Request) {
  const forwardedFor = req.headers['x-forwarded-for'];
  const ip =
    typeof forwardedFor === 'string'
      ? forwardedFor.split(',')[0].trim()
      : req.ip || '127.0.0.1';

  return {
    userAgent: req.headers['user-agent'] || 'Web Client',
    ipAddress: ip,
  };
}

export const handleLogin = async (req: Request, res: Response): Promise<void> => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        code: 'VALIDATION_ERROR',
        error: parsed.error.issues[0]?.message || 'Invalid login input.',
      });
      return;
    }

    const clientMeta = extractClientMeta(req);
    const result = await loginWithCredentials(
      parsed.data.email,
      parsed.data.password,
      clientMeta
    );

    await recordAuditEvent({
      actorType: 'ADMIN',
      actorId: result.admin.id,
      actorEmail: result.admin.email,
      actorName: result.admin.fullName,
      action: 'AUTH_LOGIN_SUCCESS',
      module: 'auth',
      outcome: 'SUCCESS',
      targetType: 'admin',
      targetId: result.admin.id,
      summary: `Administrator ${result.admin.fullName} signed in via credentials.`,
      metadata: { roles: result.admin.roles },
      ...clientMeta,
    });

    res.cookie(REFRESH_COOKIE_NAME, result.refreshToken, getCookieOptions(req));
    res.json({
      accessToken: result.accessToken,
      admin: result.admin,
    });
  } catch (error) {
    if (error instanceof AuthServiceError) {
      const attemptedEmail =
        typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : 'unknown';
      const outcome =
        error.code === 'ACCOUNT_INACTIVE' || error.code === 'ACCOUNT_LOCKED'
          ? 'DENIED'
          : 'FAILURE';
      await recordAuditEvent({
        actorType: 'ADMIN',
        actorEmail: attemptedEmail,
        actorName: attemptedEmail,
        action: outcome === 'DENIED' ? 'AUTH_LOGIN_DENIED' : 'AUTH_LOGIN_FAILED',
        module: 'auth',
        outcome,
        targetType: 'admin',
        summary: `Admin sign-in blocked for ${attemptedEmail} (${error.code}).`,
        metadata: { errorCode: error.code },
        ...extractAuditRequestMeta(req),
      });
      res.status(error.statusCode).json({ code: error.code, error: error.message });
      return;
    }
    console.error('Login error:', error);
    res.status(500).json({ code: 'INTERNAL_ERROR', error: 'Authentication service failed.' });
  }
};

export const handleFirebaseSso = async (req: Request, res: Response): Promise<void> => {
  try {
    const parsed = firebaseSsoSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        code: 'VALIDATION_ERROR',
        error: parsed.error.issues[0]?.message || 'Invalid SSO token.',
      });
      return;
    }

    const clientMeta = extractClientMeta(req);
    const result = await loginWithFirebaseToken(parsed.data.idToken, clientMeta);

    await recordAuditEvent({
      actorType: 'ADMIN',
      actorId: result.admin.id,
      actorEmail: result.admin.email,
      actorName: result.admin.fullName,
      action: 'AUTH_SSO_LOGIN',
      module: 'auth',
      outcome: 'SUCCESS',
      targetType: 'admin',
      targetId: result.admin.id,
      summary: `Administrator ${result.admin.fullName} signed in via Google SSO.`,
      metadata: { roles: result.admin.roles },
      ...clientMeta,
    });

    res.cookie(REFRESH_COOKIE_NAME, result.refreshToken, getCookieOptions(req));
    res.json({
      accessToken: result.accessToken,
      admin: result.admin,
    });
  } catch (error) {
    if (error instanceof AuthServiceError) {
      await recordAuditEvent({
        actorType: 'ADMIN',
        actorEmail: 'sso-attempt',
        actorName: 'Google SSO',
        action: 'AUTH_SSO_DENIED',
        module: 'auth',
        outcome: 'DENIED',
        summary: `Admin Google SSO sign-in denied (${error.code}).`,
        metadata: { errorCode: error.code },
        ...extractAuditRequestMeta(req),
      });
      res.status(error.statusCode).json({ code: error.code, error: error.message });
      return;
    }
    console.error('Firebase SSO error:', error);
    res.status(401).json({ code: 'SSO_FAILED', error: 'Google SSO verification failed.' });
  }
};

export const handleRefresh = async (req: Request, res: Response): Promise<void> => {
  try {
    const rawToken = req.cookies?.[REFRESH_COOKIE_NAME];
    if (!rawToken || typeof rawToken !== 'string') {
      res.status(401).json({
        code: 'NO_REFRESH_COOKIE',
        error: 'No active refresh session cookie found.',
      });
      return;
    }

    const result = await rotateRefreshToken(rawToken, extractClientMeta(req));
    res.cookie(REFRESH_COOKIE_NAME, result.refreshToken, getCookieOptions(req));
    res.json({
      accessToken: result.accessToken,
      admin: result.admin,
    });
  } catch (error) {
    res.clearCookie(REFRESH_COOKIE_NAME, getCookieOptions(req));
    if (error instanceof AuthServiceError) {
      res.status(error.statusCode).json({ code: error.code, error: error.message });
      return;
    }
    console.error('Refresh error:', error);
    res.status(401).json({ code: 'REFRESH_FAILED', error: 'Unable to refresh session.' });
  }
};

export const handleLogout = async (req: Request, res: Response): Promise<void> => {
  try {
    const rawToken = req.cookies?.[REFRESH_COOKIE_NAME];
    if (rawToken && typeof rawToken === 'string') {
      await revokeRefreshToken(rawToken);
    }
    res.clearCookie(REFRESH_COOKIE_NAME, getCookieOptions(req));
    res.json({ success: true });
  } catch (error) {
    console.error('Logout error:', error);
    res.clearCookie(REFRESH_COOKIE_NAME, getCookieOptions(req));
    res.status(500).json({ code: 'LOGOUT_ERROR', error: 'Failed to revoke session.' });
  }
};

export const handleMe = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  if (!req.admin) {
    res.status(401).json({ code: 'UNAUTHENTICATED', error: 'Not authenticated.' });
    return;
  }
  res.json({ admin: req.admin });
};

export const handleListSessions = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    if (!req.admin) {
      res.status(401).json({ code: 'UNAUTHENTICATED', error: 'Not authenticated.' });
      return;
    }
    const sessions = await getSessionsForAdmin(req.admin.id);
    res.json({ sessions });
  } catch (error) {
    console.error('List sessions error:', error);
    res.status(500).json({ code: 'INTERNAL_ERROR', error: 'Failed to load sessions.' });
  }
};

export const handleRevokeSession = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    if (!req.admin) {
      res.status(401).json({ code: 'UNAUTHENTICATED', error: 'Not authenticated.' });
      return;
    }
    const sessionId = String(req.params.sessionId || '');
    const ok = await revokeSessionById(req.admin.id, sessionId);
    if (!ok) {
      res.status(404).json({ code: 'NOT_FOUND', error: 'Session not found.' });
      return;
    }
    await recordAuditEvent({
      actorType: 'ADMIN',
      actorId: req.admin.id,
      actorEmail: req.admin.email,
      actorName: req.admin.fullName,
      action: 'AUTH_SESSION_REVOKED',
      module: 'auth',
      outcome: 'SUCCESS',
      targetType: 'refresh_token',
      targetId: sessionId,
      summary: `Revoked active refresh token session ${sessionId.slice(0, 8)}.`,
      ...extractAuditRequestMeta(req),
    });
    res.json({ success: true });
  } catch (error) {
    console.error('Revoke session error:', error);
    res.status(500).json({ code: 'INTERNAL_ERROR', error: 'Failed to revoke session.' });
  }
};
