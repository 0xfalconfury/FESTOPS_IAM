import { asc, count, desc, eq } from 'drizzle-orm';
import { type Response, Router } from 'express';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  adminRoles,
  admins,
  festRegistrations,
  permissions,
  refreshTokens,
  rolePermissions,
  roles,
  userRefreshTokens,
  users,
} from '../../db/schema.ts';
import {
  type AuthenticatedRequest,
  requirePermission,
  verifyJWT,
} from '../middleware/auth.middleware.ts';
import { extractAuditRequestMeta, recordAuditEvent } from '../services/audit.service.ts';
import { hashPassword } from '../utils/crypto.ts';

const rbacRouter = Router();

const createAdminSchema = z.object({
  email: z.string().email('Enter a valid work email.'),
  fullName: z.string().min(2).max(150),
  title: z.string().min(2).max(120).default('Operations Administrator'),
  password: z.string().min(8, 'Password must be at least 8 characters.'),
  isMfaEnabled: z.boolean().default(false),
  roleIds: z.array(z.string().uuid()).min(1, 'Assign at least one role.'),
});

const updateAdminSchema = z.object({
  isActive: z.boolean().optional(),
  isMfaEnabled: z.boolean().optional(),
  unlockAccount: z.boolean().optional(),
  title: z.string().min(2).max(120).optional(),
  roleIds: z.array(z.string().uuid()).min(1).optional(),
});

const updateRolePermissionsSchema = z.object({
  permissionIds: z.array(z.string().uuid()),
});

rbacRouter.get(
  '/permissions',
  verifyJWT,
  requirePermission(['role:manage', 'admin:read'], 'ANY'),
  async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const rows = await db
        .select()
        .from(permissions)
        .orderBy(asc(permissions.module), asc(permissions.code));
      res.json({ permissions: rows });
    } catch (error) {
      console.error('Failed to fetch permissions:', error);
      res.status(500).json({ error: 'Failed to load permission catalog.' });
    }
  }
);

rbacRouter.get(
  '/roles',
  verifyJWT,
  requirePermission(['role:manage', 'admin:read'], 'ANY'),
  async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const roleRows = await db.select().from(roles).orderBy(asc(roles.name));
      const rpRows = await db
        .select({
          roleId: rolePermissions.roleId,
          permissionId: permissions.id,
          code: permissions.code,
        })
        .from(rolePermissions)
        .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id));

      const arRows = await db.select().from(adminRoles);

      const enriched = roleRows.map((role) => {
        const assignedPerms = rpRows.filter((rp) => rp.roleId === role.id);
        const memberCount = arRows.filter((ar) => ar.roleId === role.id).length;
        return {
          ...role,
          createdAt: role.createdAt.toISOString(),
          updatedAt: role.updatedAt.toISOString(),
          permissionIds: assignedPerms.map((p) => p.permissionId),
          permissionCodes: assignedPerms.map((p) => p.code),
          memberCount,
        };
      });

      res.json({ roles: enriched });
    } catch (error) {
      console.error('Failed to fetch roles:', error);
      res.status(500).json({ error: 'Failed to load RBAC roles.' });
    }
  }
);

rbacRouter.put(
  '/roles/:roleId/permissions',
  verifyJWT,
  requirePermission(['role:manage']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const parsed = updateRolePermissionsSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid permission IDs.' });
        return;
      }

      const roleId = String(req.params.roleId || '');
      const [roleRow] = await db.select().from(roles).where(eq(roles.id, roleId)).limit(1);
      if (!roleRow) {
        res.status(404).json({ error: 'Role not found.' });
        return;
      }

      if (roleRow.name === 'SUPER_ADMIN') {
        res.status(400).json({
          error: 'SUPER_ADMIN baseline permissions cannot be stripped to prevent system lockout.',
        });
        return;
      }

      await db.transaction(async (tx) => {
        await tx.delete(rolePermissions).where(eq(rolePermissions.roleId, roleId));
        if (parsed.data.permissionIds.length > 0) {
          await tx.insert(rolePermissions).values(
            parsed.data.permissionIds.map((permissionId) => ({
              roleId,
              permissionId,
            }))
          );
        }
        await tx.update(roles).set({ updatedAt: new Date() }).where(eq(roles.id, roleId));
      });

      await recordAuditEvent({
        actorType: 'ADMIN',
        actorId: req.admin!.id,
        actorEmail: req.admin!.email,
        actorName: req.admin!.fullName,
        action: 'ROLE_PERMISSIONS_UPDATED',
        module: 'rbac',
        outcome: 'SUCCESS',
        targetType: 'role',
        targetId: roleRow.id,
        summary: `Updated permission bindings for role ${roleRow.name} (${parsed.data.permissionIds.length} claims).`,
        metadata: {
          roleName: roleRow.name,
          permissionCount: parsed.data.permissionIds.length,
        },
        ...extractAuditRequestMeta(req),
      });

      res.json({ success: true });
    } catch (error) {
      console.error('Update role permissions error:', error);
      res.status(500).json({ error: 'Failed to update role permissions.' });
    }
  }
);

rbacRouter.get(
  '/admins',
  verifyJWT,
  requirePermission(['admin:read']),
  async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const adminRows = await db
        .select({
          id: admins.id,
          email: admins.email,
          fullName: admins.fullName,
          title: admins.title,
          isActive: admins.isActive,
          isMfaEnabled: admins.isMfaEnabled,
          failedLoginAttempts: admins.failedLoginAttempts,
          lockedUntil: admins.lockedUntil,
          lastLoginAt: admins.lastLoginAt,
          createdAt: admins.createdAt,
        })
        .from(admins)
        .orderBy(asc(admins.fullName));

      const arRows = await db
        .select({
          adminId: adminRoles.adminId,
          roleId: roles.id,
          roleName: roles.name,
        })
        .from(adminRoles)
        .innerJoin(roles, eq(adminRoles.roleId, roles.id));

      const result = adminRows.map((adm) => {
        const assigned = arRows.filter((ar) => ar.adminId === adm.id);
        return {
          ...adm,
          lockedUntil: adm.lockedUntil ? adm.lockedUntil.toISOString() : null,
          lastLoginAt: adm.lastLoginAt ? adm.lastLoginAt.toISOString() : null,
          createdAt: adm.createdAt.toISOString(),
          roleIds: assigned.map((r) => r.roleId),
          roles: assigned.map((r) => r.roleName),
        };
      });

      res.json({ admins: result });
    } catch (error) {
      console.error('Fetch admins error:', error);
      res.status(500).json({ error: 'Failed to load administrators.' });
    }
  }
);

rbacRouter.post(
  '/admins',
  verifyJWT,
  requirePermission(['admin:create']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const parsed = createAdminSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message || 'Invalid administrator payload.',
        });
        return;
      }

      const data = parsed.data;
      const normalizedEmail = data.email.trim().toLowerCase();

      const existing = await db
        .select({ id: admins.id })
        .from(admins)
        .where(eq(admins.email, normalizedEmail))
        .limit(1);

      if (existing.length > 0) {
        res.status(409).json({ error: 'An administrator with this email already exists.' });
        return;
      }

      const passwordHash = await hashPassword(data.password);

      const created = await db.transaction(async (tx) => {
        const [newAdmin] = await tx
          .insert(admins)
          .values({
            email: normalizedEmail,
            fullName: data.fullName.trim(),
            title: data.title.trim(),
            passwordHash,
            isActive: true,
            isMfaEnabled: data.isMfaEnabled,
          })
          .returning();

        await tx.insert(adminRoles).values(
          data.roleIds.map((roleId) => ({
            adminId: newAdmin.id,
            roleId,
            assignedBy: req.admin!.id,
          }))
        );

        return newAdmin;
      });

      await recordAuditEvent({
        actorType: 'ADMIN',
        actorId: req.admin!.id,
        actorEmail: req.admin!.email,
        actorName: req.admin!.fullName,
        action: 'ADMIN_CREATED',
        module: 'rbac',
        outcome: 'SUCCESS',
        targetType: 'admin',
        targetId: created.id,
        summary: `Provisioned administrator account for ${created.fullName} (${created.email}).`,
        metadata: {
          email: created.email,
          roleCount: data.roleIds.length,
          isMfaEnabled: created.isMfaEnabled,
        },
        ...extractAuditRequestMeta(req),
      });

      res.status(201).json({
        admin: {
          id: created.id,
          email: created.email,
          fullName: created.fullName,
          title: created.title,
          isActive: created.isActive,
          isMfaEnabled: created.isMfaEnabled,
          createdAt: created.createdAt.toISOString(),
        },
      });
    } catch (error) {
      console.error('Create admin error:', error);
      res.status(500).json({ error: 'Failed to provision administrator.' });
    }
  }
);

rbacRouter.patch(
  '/admins/:adminId',
  verifyJWT,
  requirePermission(['admin:update']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const parsed = updateAdminSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid administrator update payload.' });
        return;
      }

      const adminId = String(req.params.adminId || '');
      if (adminId === req.admin!.id && parsed.data.isActive === false) {
        res.status(400).json({ error: 'You cannot deactivate your own active administrator session.' });
        return;
      }

      await db.transaction(async (tx) => {
        const updateSet: Record<string, unknown> = { updatedAt: new Date() };
        if (typeof parsed.data.isActive === 'boolean') updateSet.isActive = parsed.data.isActive;
        if (typeof parsed.data.isMfaEnabled === 'boolean') {
          updateSet.isMfaEnabled = parsed.data.isMfaEnabled;
        }
        if (parsed.data.title) updateSet.title = parsed.data.title.trim();
        if (parsed.data.unlockAccount) {
          updateSet.failedLoginAttempts = 0;
          updateSet.lockedUntil = null;
        }

        await tx.update(admins).set(updateSet).where(eq(admins.id, adminId));

        if (parsed.data.isActive === false) {
          await tx
            .update(refreshTokens)
            .set({ revokedAt: new Date() })
            .where(eq(refreshTokens.adminId, adminId));
        }

        if (parsed.data.roleIds) {
          await tx.delete(adminRoles).where(eq(adminRoles.adminId, adminId));
          await tx.insert(adminRoles).values(
            parsed.data.roleIds.map((roleId) => ({
              adminId,
              roleId,
              assignedBy: req.admin!.id,
            }))
          );
        }
      });

      await recordAuditEvent({
        actorType: 'ADMIN',
        actorId: req.admin!.id,
        actorEmail: req.admin!.email,
        actorName: req.admin!.fullName,
        action: 'ADMIN_UPDATED',
        module: 'rbac',
        outcome: 'SUCCESS',
        targetType: 'admin',
        targetId: adminId,
        summary: `Updated IAM settings for administrator ${adminId.slice(0, 8)}.`,
        metadata: {
          changedFields: Object.keys(parsed.data),
          isActive: parsed.data.isActive,
          isMfaEnabled: parsed.data.isMfaEnabled,
          unlocked: parsed.data.unlockAccount,
        },
        ...extractAuditRequestMeta(req),
      });

      res.json({ success: true });
    } catch (error) {
      console.error('Update admin error:', error);
      res.status(500).json({ error: 'Failed to update administrator.' });
    }
  }
);

rbacRouter.delete(
  '/admins/:adminId',
  verifyJWT,
  requirePermission(['admin:delete']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const adminId = String(req.params.adminId || '');
      if (adminId === req.admin!.id) {
        res.status(400).json({ error: 'You cannot delete your own administrator account.' });
        return;
      }

      const deleted = await db.delete(admins).where(eq(admins.id, adminId)).returning();
      if (deleted.length === 0) {
        res.status(404).json({ error: 'Administrator not found.' });
        return;
      }

      await recordAuditEvent({
        actorType: 'ADMIN',
        actorId: req.admin!.id,
        actorEmail: req.admin!.email,
        actorName: req.admin!.fullName,
        action: 'ADMIN_DELETED',
        module: 'rbac',
        outcome: 'SUCCESS',
        targetType: 'admin',
        targetId: deleted[0].id,
        summary: `Removed administrator account ${deleted[0].fullName} (${deleted[0].email}).`,
        metadata: { deletedEmail: deleted[0].email },
        ...extractAuditRequestMeta(req),
      });

      res.json({ success: true });
    } catch (error) {
      console.error('Delete admin error:', error);
      res.status(500).json({ error: 'Failed to delete administrator.' });
    }
  }
);

const userDecisionSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED', 'PENDING']),
  rejectionReason: z.string().max(500).optional(),
});

rbacRouter.get(
  '/users',
  verifyJWT,
  requirePermission(['user:approve', 'admin:read'], 'ANY'),
  async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const userRows = await db
        .select({
          id: users.id,
          email: users.email,
          fullName: users.fullName,
          phone: users.phone,
          organization: users.organization,
          userType: users.userType,
          volunteerTrack: users.volunteerTrack,
          motivation: users.motivation,
          approvalStatus: users.approvalStatus,
          rejectionReason: users.rejectionReason,
          reviewedBy: users.reviewedBy,
          reviewedAt: users.reviewedAt,
          lastLoginAt: users.lastLoginAt,
          createdAt: users.createdAt,
        })
        .from(users)
        .orderBy(desc(users.createdAt));

      const adminRows = await db
        .select({ id: admins.id, fullName: admins.fullName })
        .from(admins);
      const adminNameById = new Map(adminRows.map((a) => [a.id, a.fullName]));

      const regCounts = await db
        .select({ userId: festRegistrations.userId, total: count() })
        .from(festRegistrations)
        .groupBy(festRegistrations.userId);
      const regMap = new Map(regCounts.map((r) => [r.userId, Number(r.total)]));

      const enriched = userRows.map((u) => ({
        ...u,
        reviewedAt: u.reviewedAt ? u.reviewedAt.toISOString() : null,
        lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
        createdAt: u.createdAt.toISOString(),
        reviewerName: u.reviewedBy ? adminNameById.get(u.reviewedBy) ?? 'Administrator' : null,
        registrationCount: regMap.get(u.id) ?? 0,
      }));

      res.json({ users: enriched });
    } catch (error) {
      console.error('Failed to load portal users:', error);
      res.status(500).json({ error: 'Failed to load participant and volunteer directory.' });
    }
  }
);

rbacRouter.post(
  '/users/:userId/decision',
  verifyJWT,
  requirePermission(['user:approve']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const parsed = userDecisionSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid approval decision payload.' });
        return;
      }

      const userId = String(req.params.userId || '');
      const { decision, rejectionReason } = parsed.data;

      const [updated] = await db.transaction(async (tx) => {
        const result = await tx
          .update(users)
          .set({
            approvalStatus: decision,
            rejectionReason:
              decision === 'REJECTED'
                ? rejectionReason?.trim() || 'Declined during administrator verification.'
                : null,
            reviewedBy: req.admin!.id,
            reviewedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(users.id, userId))
          .returning();

        if (decision !== 'APPROVED') {
          await tx
            .update(userRefreshTokens)
            .set({ revokedAt: new Date() })
            .where(eq(userRefreshTokens.userId, userId));
        }

        return result;
      });

      if (!updated) {
        res.status(404).json({ error: 'Applicant account not found.' });
        return;
      }

      await recordAuditEvent({
        actorType: 'ADMIN',
        actorId: req.admin!.id,
        actorEmail: req.admin!.email,
        actorName: req.admin!.fullName,
        action: 'USER_APPROVAL_DECISION',
        module: 'users',
        outcome: decision === 'REJECTED' ? 'DENIED' : 'SUCCESS',
        targetType: 'user',
        targetId: updated.id,
        summary: `Set ${updated.userType} applicant ${updated.fullName} (${updated.email}) to ${decision}.`,
        metadata: {
          decision,
          userType: updated.userType,
          applicantEmail: updated.email,
          rejectionReason: updated.rejectionReason,
        },
        ...extractAuditRequestMeta(req),
      });

      res.json({
        user: {
          id: updated.id,
          approvalStatus: updated.approvalStatus,
          rejectionReason: updated.rejectionReason,
          reviewedAt: updated.reviewedAt ? updated.reviewedAt.toISOString() : null,
          reviewerName: req.admin!.fullName,
        },
      });
    } catch (error) {
      console.error('User approval decision error:', error);
      res.status(500).json({ error: 'Failed to update applicant approval status.' });
    }
  }
);

export { rbacRouter };
