import crypto from 'crypto';
import { and, asc, count, desc, eq, isNull } from 'drizzle-orm';
import { type Request, type Response, Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  festRegistrations,
  fests,
  shiftAssignments,
  userRefreshTokens,
  users,
  volunteerShifts,
} from '../../db/schema.ts';
import { adminAuth } from '../../lib/firebase-admin.ts';
import {
  type PortalAuthenticatedRequest,
  type PortalUserProfile,
  verifyPortalUserJWT,
} from '../middleware/portal-auth.middleware.ts';
import { extractAuditRequestMeta, recordAuditEvent } from '../services/audit.service.ts';
import { ensureSeeded } from '../services/seed.service.ts';
import {
  generateOpaqueRefreshToken,
  hashPassword,
  hashRefreshToken,
  REFRESH_TOKEN_TTL_DAYS,
  signPortalAccessToken,
  verifyPassword,
} from '../utils/crypto.ts';

const portalRouter = Router();
const PORTAL_COOKIE_NAME = 'festops_portal_refresh';

const portalAuthLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    code: 'RATE_LIMIT_EXCEEDED',
    error: 'Too many requests. Please wait a few minutes before retrying.',
  },
});

const registerSchema = z.object({
  fullName: z.string().min(2, 'Full name is required.').max(150),
  email: z.string().email('Enter a valid email address.'),
  password: z.string().min(8, 'Password must be at least 8 characters.'),
  phone: z.string().max(40).optional(),
  organization: z.string().min(2, 'Enter your school, studio, or collective.').max(150),
  userType: z.enum(['PARTICIPANT', 'VOLUNTEER', 'JUDGE']),
  volunteerTrack: z.string().max(100).optional(),
  motivation: z.string().min(10, 'Tell us briefly how you plan to participate (min 10 chars).').max(1000),
});

const loginSchema = z.object({
  email: z.string().email('Enter a valid email address.'),
  password: z.string().min(6, 'Password must be at least 6 characters.'),
});

const ssoSchema = z.object({
  idToken: z.string().min(10),
  userType: z.enum(['PARTICIPANT', 'VOLUNTEER', 'JUDGE']).default('PARTICIPANT'),
  organization: z.string().max(150).optional(),
  volunteerTrack: z.string().max(100).optional(),
});

const festRegistrationSchema = z.object({
  shiftOrTier: z.string().min(2).max(100),
});

function getPortalCookieOptions(req: Request) {
  const isHttps =
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https' ||
    process.env.NODE_ENV === 'production';

  return {
    httpOnly: true,
    secure: isHttps,
    sameSite: (isHttps ? 'none' : 'lax') as 'none' | 'lax',
    path: '/api/portal',
    maxAge: REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
  };
}

function toProfile(row: typeof users.$inferSelect): PortalUserProfile {
  return {
    id: row.id,
    email: row.email,
    fullName: row.fullName,
    phone: row.phone,
    organization: row.organization,
    userType: row.userType as 'PARTICIPANT' | 'VOLUNTEER' | 'JUDGE',
    volunteerTrack: row.volunteerTrack,
    motivation: row.motivation,
    approvalStatus: row.approvalStatus as 'PENDING' | 'APPROVED' | 'REJECTED',
    lastLoginAt: row.lastLoginAt ? row.lastLoginAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

async function issuePortalSession(
  userRow: typeof users.$inferSelect,
  req: Request,
  existingFamilyId?: string
) {
  const rawRefresh = generateOpaqueRefreshToken();
  const tokenHash = hashRefreshToken(rawRefresh);
  const familyId = existingFamilyId ?? crypto.randomUUID();
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);

  const forwardedFor = req.headers['x-forwarded-for'];
  const ip =
    typeof forwardedFor === 'string'
      ? forwardedFor.split(',')[0].trim()
      : req.ip || '127.0.0.1';

  await db.insert(userRefreshTokens).values({
    userId: userRow.id,
    tokenHash,
    familyId,
    userAgent: req.headers['user-agent'] || 'Web Client',
    ipAddress: ip,
    expiresAt,
  });

  const accessToken = signPortalAccessToken({
    sub: userRow.id,
    email: userRow.email,
    userType: userRow.userType as 'PARTICIPANT' | 'VOLUNTEER' | 'JUDGE',
  });

  return { accessToken, rawRefresh, user: toProfile(userRow) };
}

// 1. Register New Participant or Volunteer (Always starts as PENDING)
portalRouter.post('/register', portalAuthLimiter, async (req: Request, res: Response) => {
  try {
    await ensureSeeded();

    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        code: 'VALIDATION_ERROR',
        error: parsed.error.issues[0]?.message || 'Invalid registration details.',
      });
      return;
    }

    const data = parsed.data;
    const normalizedEmail = data.email.trim().toLowerCase();

    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);

    if (existing.length > 0) {
      res.status(409).json({
        code: 'EMAIL_EXISTS',
        error: 'An account with this email is already registered. Sign in to check your approval status.',
      });
      return;
    }

    const passwordHash = await hashPassword(data.password);
    const [created] = await db
      .insert(users)
      .values({
        email: normalizedEmail,
        fullName: data.fullName.trim(),
        phone: data.phone?.trim() || null,
        organization: data.organization.trim(),
        passwordHash,
        userType: data.userType,
        volunteerTrack:
          data.userType === 'VOLUNTEER'
            ? data.volunteerTrack?.trim() || 'General Operations'
            : data.userType === 'JUDGE'
              ? data.volunteerTrack?.trim() || 'General Jury Panel'
              : null,
        motivation: data.motivation.trim(),
        approvalStatus: 'PENDING',
      })
      .returning();

    await recordAuditEvent({
      actorType: created.userType as 'PARTICIPANT' | 'VOLUNTEER' | 'JUDGE',
      actorId: created.id,
      actorEmail: created.email,
      actorName: created.fullName,
      action: 'PORTAL_ACCOUNT_APPLIED',
      module: 'users',
      outcome: 'SUCCESS',
      targetType: 'user',
      targetId: created.id,
      summary: `Submitted ${created.userType} access application for ${created.fullName} (${created.organization}).`,
      metadata: {
        userType: created.userType,
        organization: created.organization,
        volunteerTrack: created.volunteerTrack,
      },
      ...extractAuditRequestMeta(req),
    });

    res.status(201).json({
      code: 'APPROVAL_PENDING',
      message:
        'Registration submitted. An administrator must approve your account before you can enter the portal.',
      user: toProfile(created),
    });
  } catch (error) {
    console.error('Portal register error:', error);
    res.status(500).json({ error: 'Unable to submit registration.' });
  }
});

// 2. Participant / Volunteer Login (Blocks PENDING and REJECTED accounts!)
portalRouter.post('/login', portalAuthLimiter, async (req: Request, res: Response) => {
  try {
    await ensureSeeded();

    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        code: 'VALIDATION_ERROR',
        error: parsed.error.issues[0]?.message || 'Invalid email or password.',
      });
      return;
    }

    const normalizedEmail = parsed.data.email.trim().toLowerCase();
    const [userRow] = await db
      .select()
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);

    if (!userRow || !userRow.passwordHash) {
      res.status(401).json({
        code: 'INVALID_CREDENTIALS',
        error: 'Invalid email or password.',
      });
      return;
    }

    const valid = await verifyPassword(parsed.data.password, userRow.passwordHash);
    if (!valid) {
      await recordAuditEvent({
        actorType: userRow.userType as 'PARTICIPANT' | 'VOLUNTEER' | 'JUDGE',
        actorId: userRow.id,
        actorEmail: userRow.email,
        actorName: userRow.fullName,
        action: 'PORTAL_LOGIN_FAILED',
        module: 'auth',
        outcome: 'FAILURE',
        targetType: 'user',
        targetId: userRow.id,
        summary: `Invalid password attempt for portal account ${userRow.email}.`,
        ...extractAuditRequestMeta(req),
      });
      res.status(401).json({
        code: 'INVALID_CREDENTIALS',
        error: 'Invalid email or password.',
      });
      return;
    }

    if (userRow.approvalStatus === 'PENDING') {
      await recordAuditEvent({
        actorType: userRow.userType as 'PARTICIPANT' | 'VOLUNTEER' | 'JUDGE',
        actorId: userRow.id,
        actorEmail: userRow.email,
        actorName: userRow.fullName,
        action: 'PORTAL_LOGIN_BLOCKED_PENDING',
        module: 'auth',
        outcome: 'DENIED',
        targetType: 'user',
        targetId: userRow.id,
        summary: `Blocked portal login for unapproved ${userRow.userType} (${userRow.email}).`,
        ...extractAuditRequestMeta(req),
      });
      res.status(403).json({
        code: 'APPROVAL_PENDING',
        error:
          'Your registration is currently pending administrator review. Access unlocks once approved.',
        user: toProfile(userRow),
      });
      return;
    }

    if (userRow.approvalStatus === 'REJECTED') {
      await recordAuditEvent({
        actorType: userRow.userType as 'PARTICIPANT' | 'VOLUNTEER' | 'JUDGE',
        actorId: userRow.id,
        actorEmail: userRow.email,
        actorName: userRow.fullName,
        action: 'PORTAL_LOGIN_BLOCKED_REJECTED',
        module: 'auth',
        outcome: 'DENIED',
        targetType: 'user',
        targetId: userRow.id,
        summary: `Blocked portal login for rejected ${userRow.userType} (${userRow.email}).`,
        ...extractAuditRequestMeta(req),
      });
      res.status(403).json({
        code: 'APPROVAL_REJECTED',
        error:
          userRow.rejectionReason ||
          'Your application was not approved by the festival administration team.',
        rejectionReason: userRow.rejectionReason,
        user: toProfile(userRow),
      });
      return;
    }

    const [updated] = await db
      .update(users)
      .set({ lastLoginAt: new Date(), updatedAt: new Date() })
      .where(eq(users.id, userRow.id))
      .returning();

    const session = await issuePortalSession(updated, req);
    await recordAuditEvent({
      actorType: updated.userType as 'PARTICIPANT' | 'VOLUNTEER' | 'JUDGE',
      actorId: updated.id,
      actorEmail: updated.email,
      actorName: updated.fullName,
      action: 'PORTAL_LOGIN_SUCCESS',
      module: 'auth',
      outcome: 'SUCCESS',
      targetType: 'user',
      targetId: updated.id,
      summary: `Approved ${updated.userType} ${updated.fullName} signed into portal.`,
      metadata: { userType: updated.userType },
      ...extractAuditRequestMeta(req),
    });

    res.cookie(PORTAL_COOKIE_NAME, session.rawRefresh, getPortalCookieOptions(req));
    res.json({
      accessToken: session.accessToken,
      user: session.user,
    });
  } catch (error) {
    console.error('Portal login error:', error);
    res.status(500).json({ error: 'Authentication service failed.' });
  }
});

// 3. Google Workspace SSO for Participants & Volunteers (New sign-ins start as PENDING)
portalRouter.post('/firebase-sso', portalAuthLimiter, async (req: Request, res: Response) => {
  try {
    await ensureSeeded();

    const parsed = ssoSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid Google SSO payload.' });
      return;
    }

    const decoded = await adminAuth.verifyIdToken(parsed.data.idToken);
    const email = (decoded.email || '').trim().toLowerCase();
    if (!email) {
      res.status(400).json({ error: 'Google account did not provide an email.' });
      return;
    }

    const [existing] = await db
      .select()
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    let userRow = existing;
    if (!userRow) {
      const [inserted] = await db
        .insert(users)
        .values({
          firebaseUid: decoded.uid,
          email,
          fullName: decoded.name || email.split('@')[0],
          organization: parsed.data.organization?.trim() || 'Google Workspace Member',
          userType: parsed.data.userType,
          volunteerTrack:
            parsed.data.userType === 'VOLUNTEER'
              ? parsed.data.volunteerTrack?.trim() || 'General Operations'
              : parsed.data.userType === 'JUDGE'
                ? parsed.data.volunteerTrack?.trim() || 'General Jury Panel'
                : null,
          motivation: 'Signed up via Google SSO.',
          approvalStatus: 'PENDING',
        })
        .returning();
      userRow = inserted;
    }

    if (userRow.approvalStatus === 'PENDING') {
      res.status(403).json({
        code: 'APPROVAL_PENDING',
        error:
          'Your Google account has been registered and is awaiting administrator approval.',
        user: toProfile(userRow),
      });
      return;
    }

    if (userRow.approvalStatus === 'REJECTED') {
      res.status(403).json({
        code: 'APPROVAL_REJECTED',
        error: userRow.rejectionReason || 'Your account was declined by an administrator.',
        rejectionReason: userRow.rejectionReason,
        user: toProfile(userRow),
      });
      return;
    }

    const [updated] = await db
      .update(users)
      .set({ firebaseUid: decoded.uid, lastLoginAt: new Date(), updatedAt: new Date() })
      .where(eq(users.id, userRow.id))
      .returning();

    const session = await issuePortalSession(updated, req);
    res.cookie(PORTAL_COOKIE_NAME, session.rawRefresh, getPortalCookieOptions(req));
    res.json({
      accessToken: session.accessToken,
      user: session.user,
    });
  } catch (error) {
    console.error('Portal SSO error:', error);
    res.status(401).json({ error: 'Google SSO verification failed.' });
  }
});

// 4. Refresh Token Rotation for Approved Portal Users
portalRouter.post('/refresh', portalAuthLimiter, async (req: Request, res: Response) => {
  try {
    await ensureSeeded();

    const rawToken = req.cookies?.[PORTAL_COOKIE_NAME];
    if (!rawToken || typeof rawToken !== 'string') {
      res.status(401).json({ code: 'NO_REFRESH_COOKIE', error: 'No portal session cookie.' });
      return;
    }

    const tokenHash = hashRefreshToken(rawToken);
    const [stored] = await db
      .select()
      .from(userRefreshTokens)
      .where(eq(userRefreshTokens.tokenHash, tokenHash))
      .limit(1);

    if (!stored) {
      res.clearCookie(PORTAL_COOKIE_NAME, getPortalCookieOptions(req));
      res.status(401).json({ error: 'Invalid refresh session.' });
      return;
    }

    if (stored.revokedAt !== null) {
      await db
        .update(userRefreshTokens)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(userRefreshTokens.familyId, stored.familyId),
            isNull(userRefreshTokens.revokedAt)
          )
        );
      res.clearCookie(PORTAL_COOKIE_NAME, getPortalCookieOptions(req));
      res.status(401).json({ error: 'Session revoked due to token reuse.' });
      return;
    }

    if (stored.expiresAt <= new Date()) {
      res.clearCookie(PORTAL_COOKIE_NAME, getPortalCookieOptions(req));
      res.status(401).json({ error: 'Session expired.' });
      return;
    }

    const [userRow] = await db
      .select()
      .from(users)
      .where(eq(users.id, stored.userId))
      .limit(1);

    if (!userRow || userRow.approvalStatus !== 'APPROVED') {
      res.clearCookie(PORTAL_COOKIE_NAME, getPortalCookieOptions(req));
      res.status(403).json({ error: 'Account is not approved.' });
      return;
    }

    const newRawRefresh = generateOpaqueRefreshToken();
    const newHash = hashRefreshToken(newRawRefresh);
    const newId = crypto.randomUUID();
    const newExpires = new Date(Date.now() + REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);

    await db.transaction(async (tx) => {
      await tx
        .update(userRefreshTokens)
        .set({ revokedAt: new Date(), replacedByTokenId: newId })
        .where(eq(userRefreshTokens.id, stored.id));

      await tx.insert(userRefreshTokens).values({
        id: newId,
        userId: userRow.id,
        tokenHash: newHash,
        familyId: stored.familyId,
        userAgent: req.headers['user-agent'] || stored.userAgent,
        ipAddress: stored.ipAddress,
        expiresAt: newExpires,
      });
    });

    const accessToken = signPortalAccessToken({
      sub: userRow.id,
      email: userRow.email,
      userType: userRow.userType as 'PARTICIPANT' | 'VOLUNTEER' | 'JUDGE',
    });

    res.cookie(PORTAL_COOKIE_NAME, newRawRefresh, getPortalCookieOptions(req));
    res.json({ accessToken, user: toProfile(userRow) });
  } catch (error) {
    console.error('Portal refresh error:', error);
    res.clearCookie(PORTAL_COOKIE_NAME, getPortalCookieOptions(req));
    res.status(401).json({ error: 'Unable to refresh portal session.' });
  }
});

// 5. Logout Portal User
portalRouter.post('/logout', async (req: Request, res: Response) => {
  try {
    const rawToken = req.cookies?.[PORTAL_COOKIE_NAME];
    if (rawToken && typeof rawToken === 'string') {
      const tokenHash = hashRefreshToken(rawToken);
      const [stored] = await db
        .select()
        .from(userRefreshTokens)
        .where(eq(userRefreshTokens.tokenHash, tokenHash))
        .limit(1);
      if (stored) {
        await db
          .update(userRefreshTokens)
          .set({ revokedAt: new Date() })
          .where(eq(userRefreshTokens.familyId, stored.familyId));
      }
    }
  } finally {
    res.clearCookie(PORTAL_COOKIE_NAME, getPortalCookieOptions(req));
    res.json({ success: true });
  }
});

// 6. Get Current Approved Portal User
portalRouter.get('/me', verifyPortalUserJWT, (req: PortalAuthenticatedRequest, res: Response) => {
  res.json({ user: req.portalUser });
});

// 7. Browse Festivals & User Registrations (Approved Users Only)
portalRouter.get(
  '/fests',
  verifyPortalUserJWT,
  async (req: PortalAuthenticatedRequest, res: Response) => {
    try {
      const allFests = await db
        .select()
        .from(fests)
        .where(isNull(fests.deletedAt))
        .orderBy(desc(fests.startDate));
      const userRegs = await db
        .select()
        .from(festRegistrations)
        .where(eq(festRegistrations.userId, req.portalUser!.id));

      const regCounts = await db
        .select({
          festId: festRegistrations.festId,
          total: count(),
        })
        .from(festRegistrations)
        .groupBy(festRegistrations.festId);

      const regByFest = new Map(userRegs.map((r) => [r.festId, r]));
      const countByFest = new Map(regCounts.map((c) => [c.festId, Number(c.total)]));

      const items = allFests
        .filter((f) => f.status !== 'ARCHIVED')
        .map((f) => {
          const myReg = regByFest.get(f.id);
          return {
            id: f.id,
            slug: f.slug,
            name: f.name,
            category: f.category,
            venue: f.venue,
            city: f.city,
            startDate: f.startDate.toISOString(),
            endDate: f.endDate.toISOString(),
            expectedAttendance: f.expectedAttendance,
            status: f.status,
            coverImageUrl: f.coverImageUrl,
            description: f.description,
            registeredCount: countByFest.get(f.id) ?? 0,
            myRegistration: myReg
              ? {
                  id: myReg.id,
                  roleType: myReg.roleType,
                  shiftOrTier: myReg.shiftOrTier,
                  status: myReg.status,
                  createdAt: myReg.createdAt.toISOString(),
                }
              : null,
          };
        });

      res.json({ fests: items });
    } catch (error) {
      console.error('Portal fests error:', error);
      res.status(500).json({ error: 'Failed to load festivals.' });
    }
  }
);

// 8. Register for a Festival (Participant Pass or Volunteer Crew Shift)
portalRouter.post(
  '/fests/:festId/register',
  verifyPortalUserJWT,
  async (req: PortalAuthenticatedRequest, res: Response) => {
    try {
      const parsed = festRegistrationSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Select a pass tier or volunteer shift.' });
        return;
      }

      const festId = String(req.params.festId || '');
      const [festRow] = await db
        .select()
        .from(fests)
        .where(and(eq(fests.id, festId), isNull(fests.deletedAt)))
        .limit(1);
      if (!festRow) {
        res.status(404).json({ error: 'Festival not found.' });
        return;
      }

      const [created] = await db
        .insert(festRegistrations)
        .values({
          festId: festRow.id,
          userId: req.portalUser!.id,
          roleType: req.portalUser!.userType,
          shiftOrTier: parsed.data.shiftOrTier.trim(),
          status: 'CONFIRMED',
        })
        .onConflictDoUpdate({
          target: [festRegistrations.festId, festRegistrations.userId],
          set: {
            shiftOrTier: parsed.data.shiftOrTier.trim(),
            roleType: req.portalUser!.userType,
            status: 'CONFIRMED',
          },
        })
        .returning();

      await recordAuditEvent({
        actorType: req.portalUser!.userType,
        actorId: req.portalUser!.id,
        actorEmail: req.portalUser!.email,
        actorName: req.portalUser!.fullName,
        action: 'FEST_REGISTRATION_CONFIRMED',
        module: 'fests',
        outcome: 'SUCCESS',
        targetType: 'fest',
        targetId: festRow.id,
        summary: `${req.portalUser!.fullName} registered for "${festRow.name}" (${created.shiftOrTier}).`,
        metadata: { festName: festRow.name, shiftOrTier: created.shiftOrTier },
        ...extractAuditRequestMeta(req),
      });

      res.status(201).json({
        registration: {
          id: created.id,
          roleType: created.roleType,
          shiftOrTier: created.shiftOrTier,
          status: created.status,
          createdAt: created.createdAt.toISOString(),
        },
      });
    } catch (error) {
      console.error('Fest registration error:', error);
      res.status(500).json({ error: 'Failed to confirm festival registration.' });
    }
  }
);

// 9. Withdraw Festival Registration
portalRouter.delete(
  '/fests/:festId/register',
  verifyPortalUserJWT,
  async (req: PortalAuthenticatedRequest, res: Response) => {
    try {
      const festId = String(req.params.festId || '');
      await db
        .delete(festRegistrations)
        .where(
          and(
            eq(festRegistrations.festId, festId),
            eq(festRegistrations.userId, req.portalUser!.id)
          )
        );

      await recordAuditEvent({
        actorType: req.portalUser!.userType,
        actorId: req.portalUser!.id,
        actorEmail: req.portalUser!.email,
        actorName: req.portalUser!.fullName,
        action: 'FEST_REGISTRATION_WITHDRAWN',
        module: 'fests',
        outcome: 'SUCCESS',
        targetType: 'fest',
        targetId: festId,
        summary: `${req.portalUser!.fullName} withdrew festival registration.`,
        ...extractAuditRequestMeta(req),
      });

      res.json({ success: true });
    } catch (error) {
      console.error('Withdraw registration error:', error);
      res.status(500).json({ error: 'Failed to withdraw registration.' });
    }
  }
);

// 10. Browse Volunteer Shifts (Approved Volunteers Only)
portalRouter.get(
  '/shifts',
  verifyPortalUserJWT,
  async (req: PortalAuthenticatedRequest, res: Response) => {
    try {
      if (req.portalUser!.userType !== 'VOLUNTEER') {
        res.status(403).json({
          code: 'VOLUNTEERS_ONLY',
          error: 'Shift roster access is restricted to approved Volunteer accounts.',
        });
        return;
      }

      const shiftRows = await db
        .select({
          id: volunteerShifts.id,
          festId: volunteerShifts.festId,
          festName: fests.name,
          festCity: fests.city,
          title: volunteerShifts.title,
          track: volunteerShifts.track,
          location: volunteerShifts.location,
          startTime: volunteerShifts.startTime,
          endTime: volunteerShifts.endTime,
          capacity: volunteerShifts.capacity,
          status: volunteerShifts.status,
          instructions: volunteerShifts.instructions,
        })
        .from(volunteerShifts)
        .innerJoin(fests, eq(volunteerShifts.festId, fests.id))
        .where(isNull(fests.deletedAt))
        .orderBy(asc(volunteerShifts.startTime));

      const [countsRows, myAssignments] = await Promise.all([
        db
          .select({ shiftId: shiftAssignments.shiftId, total: count() })
          .from(shiftAssignments)
          .groupBy(shiftAssignments.shiftId),
        db
          .select()
          .from(shiftAssignments)
          .where(eq(shiftAssignments.userId, req.portalUser!.id)),
      ]);

      const countByShift = new Map(countsRows.map((c) => [c.shiftId, Number(c.total)]));
      const myByShift = new Map(myAssignments.map((a) => [a.shiftId, a]));

      let totalMinutesLogged = 0;
      for (const a of myAssignments) {
        totalMinutesLogged += a.minutesLogged;
      }

      const items = shiftRows.map((s) => {
        const mine = myByShift.get(s.id);
        return {
          id: s.id,
          festId: s.festId,
          festName: s.festName,
          festCity: s.festCity,
          title: s.title,
          track: s.track,
          location: s.location,
          startTime: s.startTime.toISOString(),
          endTime: s.endTime.toISOString(),
          capacity: s.capacity,
          filledCount: countByShift.get(s.id) ?? 0,
          status: s.status,
          instructions: s.instructions,
          myAssignment: mine
            ? {
                id: mine.id,
                status: mine.status,
                checkedInAt: mine.checkedInAt ? mine.checkedInAt.toISOString() : null,
                completedAt: mine.completedAt ? mine.completedAt.toISOString() : null,
                minutesLogged: mine.minutesLogged,
                assignedAt: mine.assignedAt.toISOString(),
              }
            : null,
        };
      });

      res.json({
        shifts: items,
        totalMinutesLogged,
        claimedCount: myAssignments.length,
      });
    } catch (error) {
      console.error('Portal shifts error:', error);
      res.status(500).json({ error: 'Failed to load volunteer shifts.' });
    }
  }
);

// 11. Claim a Volunteer Shift (Transactional Capacity Enforcement)
portalRouter.post(
  '/shifts/:shiftId/claim',
  verifyPortalUserJWT,
  async (req: PortalAuthenticatedRequest, res: Response) => {
    try {
      if (req.portalUser!.userType !== 'VOLUNTEER') {
        res.status(403).json({
          code: 'VOLUNTEERS_ONLY',
          error: 'Only approved Volunteer accounts can claim crew shifts.',
        });
        return;
      }

      const shiftId = String(req.params.shiftId || '');
      const userId = req.portalUser!.id;

      const outcome = await db.transaction(async (tx) => {
        const [shiftRow] = await tx
          .select()
          .from(volunteerShifts)
          .where(eq(volunteerShifts.id, shiftId))
          .limit(1);

        if (!shiftRow) {
          return { status: 404 as const, error: 'Volunteer shift not found.' };
        }

        if (shiftRow.status !== 'OPEN') {
          return {
            status: 400 as const,
            error: 'This shift is no longer open for new volunteer claims.',
          };
        }

        const existing = await tx
          .select({ id: shiftAssignments.id })
          .from(shiftAssignments)
          .where(
            and(eq(shiftAssignments.shiftId, shiftId), eq(shiftAssignments.userId, userId))
          )
          .limit(1);

        if (existing.length > 0) {
          return { status: 409 as const, error: 'You have already claimed this shift.' };
        }

        const [{ value: filledCount }] = await tx
          .select({ value: count() })
          .from(shiftAssignments)
          .where(eq(shiftAssignments.shiftId, shiftId));

        if (Number(filledCount) >= shiftRow.capacity) {
          return {
            status: 409 as const,
            error: 'This shift has reached full volunteer capacity.',
          };
        }

        const [created] = await tx
          .insert(shiftAssignments)
          .values({
            shiftId,
            userId,
            status: 'ASSIGNED',
            minutesLogged: 0,
          })
          .returning();

        return { status: 201 as const, shift: shiftRow, assignment: created };
      });

      if (outcome.status !== 201) {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }

      await recordAuditEvent({
        actorType: 'VOLUNTEER',
        actorId: req.portalUser!.id,
        actorEmail: req.portalUser!.email,
        actorName: req.portalUser!.fullName,
        action: 'SHIFT_CLAIMED',
        module: 'shifts',
        outcome: 'SUCCESS',
        targetType: 'volunteer_shift',
        targetId: outcome.shift.id,
        summary: `${req.portalUser!.fullName} claimed shift "${outcome.shift.title}".`,
        metadata: {
          shiftTitle: outcome.shift.title,
          track: outcome.shift.track,
          location: outcome.shift.location,
        },
        ...extractAuditRequestMeta(req),
      });

      res.status(201).json({
        assignment: {
          id: outcome.assignment.id,
          status: outcome.assignment.status,
          checkedInAt: null,
          completedAt: null,
          minutesLogged: outcome.assignment.minutesLogged,
          assignedAt: outcome.assignment.assignedAt.toISOString(),
        },
      });
    } catch (error) {
      console.error('Claim shift error:', error);
      res.status(500).json({ error: 'Failed to claim volunteer shift.' });
    }
  }
);

// 12. Release a Claimed Volunteer Shift (Disallowed once Completed)
portalRouter.delete(
  '/shifts/:shiftId/claim',
  verifyPortalUserJWT,
  async (req: PortalAuthenticatedRequest, res: Response) => {
    try {
      if (req.portalUser!.userType !== 'VOLUNTEER') {
        res.status(403).json({
          code: 'VOLUNTEERS_ONLY',
          error: 'Only approved Volunteer accounts can modify shift claims.',
        });
        return;
      }

      const shiftId = String(req.params.shiftId || '');
      const [existing] = await db
        .select({
          assignment: shiftAssignments,
          shiftTitle: volunteerShifts.title,
        })
        .from(shiftAssignments)
        .innerJoin(volunteerShifts, eq(shiftAssignments.shiftId, volunteerShifts.id))
        .where(
          and(
            eq(shiftAssignments.shiftId, shiftId),
            eq(shiftAssignments.userId, req.portalUser!.id)
          )
        )
        .limit(1);

      if (!existing) {
        res.status(404).json({ error: 'Shift claim not found.' });
        return;
      }

      if (existing.assignment.status === 'COMPLETED') {
        res.status(400).json({
          error: 'Completed shifts with verified service hours cannot be released.',
        });
        return;
      }

      await db.delete(shiftAssignments).where(eq(shiftAssignments.id, existing.assignment.id));

      await recordAuditEvent({
        actorType: 'VOLUNTEER',
        actorId: req.portalUser!.id,
        actorEmail: req.portalUser!.email,
        actorName: req.portalUser!.fullName,
        action: 'SHIFT_RELEASED',
        module: 'shifts',
        outcome: 'SUCCESS',
        targetType: 'volunteer_shift',
        targetId: shiftId,
        summary: `${req.portalUser!.fullName} released shift "${existing.shiftTitle}".`,
        metadata: { shiftTitle: existing.shiftTitle },
        ...extractAuditRequestMeta(req),
      });

      res.json({ success: true });
    } catch (error) {
      console.error('Release shift error:', error);
      res.status(500).json({ error: 'Failed to release volunteer shift.' });
    }
  }
);

export { portalRouter };
