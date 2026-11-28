import { and, count, desc, eq, isNotNull, isNull } from 'drizzle-orm';
import { type Response, Router } from 'express';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import { admins, fests } from '../../db/schema.ts';
import {
  type AuthenticatedRequest,
  requirePermission,
  verifyJWT,
} from '../middleware/auth.middleware.ts';
import { extractAuditRequestMeta, recordAuditEvent } from '../services/audit.service.ts';

const festsRouter = Router();

const createFestSchema = z
  .object({
    name: z.string().min(3, 'Festival name must be at least 3 characters.').max(180),
    category: z.string().min(2).max(64),
    venue: z.string().min(2).max(180),
    city: z.string().min(2).max(100),
    startDate: z.string().datetime({ offset: true }).or(z.string().min(8)),
    endDate: z.string().datetime({ offset: true }).or(z.string().min(8)),
    expectedAttendance: z.coerce.number().int().min(0).max(2000000),
    allocatedBudgetCents: z.coerce.number().int().min(0),
    description: z.string().min(10, 'Description must be at least 10 characters.').max(2000),
    coverImageUrl: z.string().optional(),
  })
  .refine((data) => new Date(data.endDate) >= new Date(data.startDate), {
    message: 'End date must be on or after start date.',
    path: ['endDate'],
  });

const updateFestSchema = z.object({
  name: z.string().min(3, 'Festival name must be at least 3 characters.').max(180).optional(),
  category: z.string().min(2).max(64).optional(),
  venue: z.string().min(2).max(180).optional(),
  city: z.string().min(2).max(100).optional(),
  startDate: z.string().datetime({ offset: true }).or(z.string().min(8)).optional(),
  endDate: z.string().datetime({ offset: true }).or(z.string().min(8)).optional(),
  status: z.enum(['DRAFT', 'PLANNING', 'ACTIVE', 'COMPLETED', 'ARCHIVED']).optional(),
  expectedAttendance: z.coerce.number().int().min(0).max(2000000).optional(),
  allocatedBudgetCents: z.coerce.number().int().min(0).optional(),
  description: z.string().min(10, 'Description must be at least 10 characters.').max(2000).optional(),
});

const feesReviewSchema = z.object({
  allocatedBudgetCents: z.coerce.number().int().min(0).optional(),
  feedback: z.string().trim().max(1000).optional(),
});

const budgetDecisionSchema = z
  .object({
    decision: z.enum(['APPROVED', 'REVISION_REQUIRED', 'REJECTED', 'PENDING']),
    feedback: z.string().trim().max(1000).optional(),
  })
  .refine(
    (data) => {
      if (data.decision === 'REVISION_REQUIRED' || data.decision === 'REJECTED') {
        return Boolean(data.feedback && data.feedback.trim().length >= 5);
      }
      return true;
    },
    {
      message:
        'Please provide clear feedback (at least 5 characters) when requesting revision or rejecting.',
      path: ['feedback'],
    }
  );

const deleteConfirmationSchema = z.object({
  confirmText: z
    .string()
    .trim()
    .refine((val) => val.toLowerCase() === 'delete', {
      message: 'Please type "delete" to confirm removing this event.',
    }),
});

function slugify(input: string): string {
  const base = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 90);
  const suffix = Math.random().toString(36).slice(2, 7);
  return `${base}-${suffix}`;
}

async function getAdminNameMap(): Promise<Map<string, string>> {
  const allAdmins = await db
    .select({
      id: admins.id,
      fullName: admins.fullName,
    })
    .from(admins);
  return new Map(allAdmins.map((a) => [a.id, a.fullName]));
}

function serializeFest(
  row: typeof fests.$inferSelect,
  adminNameMap: Map<string, string>
) {
  return {
    ...row,
    startDate: row.startDate.toISOString(),
    endDate: row.endDate.toISOString(),
    feesReviewedAt: row.feesReviewedAt ? row.feesReviewedAt.toISOString() : null,
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    creatorName: row.createdBy ? adminNameMap.get(row.createdBy) ?? 'System' : 'Archived Admin',
    approverName: row.approvedBy ? adminNameMap.get(row.approvedBy) ?? 'Reviewer' : null,
    feesReviewerName: row.feesReviewedBy
      ? adminNameMap.get(row.feesReviewedBy) ?? 'Fees Reviewer'
      : null,
    deletedByName: row.deletedBy ? adminNameMap.get(row.deletedBy) ?? 'Administrator' : null,
  };
}

festsRouter.get(
  '/',
  verifyJWT,
  requirePermission(['fest:read', 'user:approve', 'budget:approve'], 'ANY'),
  async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const [rows, binCountRows, adminNameMap] = await Promise.all([
        db.select().from(fests).where(isNull(fests.deletedAt)).orderBy(desc(fests.createdAt)),
        db.select({ total: count() }).from(fests).where(isNotNull(fests.deletedAt)),
        getAdminNameMap(),
      ]);

      res.json({
        fests: rows.map((row) => serializeFest(row, adminNameMap)),
        binCount: Number(binCountRows[0]?.total ?? 0),
      });
    } catch (error) {
      console.error('Failed to fetch fests:', error);
      res.status(500).json({ error: 'Unable to load festivals.' });
    }
  }
);

festsRouter.get(
  '/bin',
  verifyJWT,
  requirePermission(['fest:read', 'fest:delete'], 'ANY'),
  async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const [rows, adminNameMap] = await Promise.all([
        db.select().from(fests).where(isNotNull(fests.deletedAt)).orderBy(desc(fests.deletedAt)),
        getAdminNameMap(),
      ]);

      res.json({
        fests: rows.map((row) => serializeFest(row, adminNameMap)),
      });
    } catch (error) {
      console.error('Failed to fetch binned fests:', error);
      res.status(500).json({ error: 'Unable to load deleted festivals in bin.' });
    }
  }
);

festsRouter.post(
  '/',
  verifyJWT,
  requirePermission(['fest:create']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const parsed = createFestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          code: 'VALIDATION_ERROR',
          error: parsed.error.issues[0]?.message || 'Invalid festival payload.',
        });
        return;
      }

      const data = parsed.data;
      const [created] = await db
        .insert(fests)
        .values({
          slug: slugify(data.name),
          name: data.name.trim(),
          category: data.category.trim(),
          venue: data.venue.trim(),
          city: data.city.trim(),
          startDate: new Date(data.startDate),
          endDate: new Date(data.endDate),
          expectedAttendance: data.expectedAttendance,
          estimatedBudgetCents: data.allocatedBudgetCents,
          allocatedBudgetCents: data.allocatedBudgetCents,
          feesStageStatus: 'PENDING_FEES_REVIEW',
          feesFeedback: null,
          feesReviewedBy: null,
          feesReviewedAt: null,
          budgetStatus: 'PENDING',
          budgetFeedback: null,
          status: 'PLANNING',
          coverImageUrl:
            data.coverImageUrl || '/src/assets/images/fest_sonic_horizon_1794932971579.jpg',
          description: data.description.trim(),
          createdBy: req.admin!.id,
        })
        .returning();

      await recordAuditEvent({
        actorType: 'ADMIN',
        actorId: req.admin!.id,
        actorEmail: req.admin!.email,
        actorName: req.admin!.fullName,
        action: 'FEST_CREATED',
        module: 'fests',
        outcome: 'SUCCESS',
        targetType: 'fest',
        targetId: created.id,
        summary: `Created festival "${created.name}" in ${created.city} with estimated budget $${Math.round(created.estimatedBudgetCents / 100).toLocaleString('en-US')} (awaiting Fees & User Approval).`,
        metadata: {
          slug: created.slug,
          category: created.category,
          estimatedBudgetCents: created.estimatedBudgetCents,
          feesStageStatus: created.feesStageStatus,
        },
        ...extractAuditRequestMeta(req),
      });

      const adminNameMap = await getAdminNameMap();
      res.status(201).json({
        fest: serializeFest(created, adminNameMap),
      });
    } catch (error) {
      console.error('Create fest error:', error);
      res.status(500).json({ error: 'Failed to create festival.' });
    }
  }
);

festsRouter.patch(
  '/:id',
  verifyJWT,
  requirePermission(['fest:update']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const parsed = updateFestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          code: 'VALIDATION_ERROR',
          error: parsed.error.issues[0]?.message || 'Invalid update fields.',
        });
        return;
      }

      const festId = String(req.params.id || '');
      const [existing] = await db
        .select()
        .from(fests)
        .where(and(eq(fests.id, festId), isNull(fests.deletedAt)))
        .limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Festival not found.' });
        return;
      }

      const nextStartDate = parsed.data.startDate
        ? new Date(parsed.data.startDate)
        : existing.startDate;
      const nextEndDate = parsed.data.endDate ? new Date(parsed.data.endDate) : existing.endDate;

      if (
        Number.isNaN(nextStartDate.getTime()) ||
        Number.isNaN(nextEndDate.getTime()) ||
        nextEndDate < nextStartDate
      ) {
        res.status(400).json({
          code: 'VALIDATION_ERROR',
          error: 'End date must be on or after start date.',
        });
        return;
      }

      const updateValues: Partial<typeof fests.$inferInsert> = {
        updatedAt: new Date(),
      };
      if (parsed.data.name !== undefined) updateValues.name = parsed.data.name.trim();
      if (parsed.data.category !== undefined) updateValues.category = parsed.data.category.trim();
      if (parsed.data.venue !== undefined) updateValues.venue = parsed.data.venue.trim();
      if (parsed.data.city !== undefined) updateValues.city = parsed.data.city.trim();
      if (parsed.data.startDate !== undefined) updateValues.startDate = nextStartDate;
      if (parsed.data.endDate !== undefined) updateValues.endDate = nextEndDate;
      if (parsed.data.status !== undefined) updateValues.status = parsed.data.status;
      if (parsed.data.expectedAttendance !== undefined) {
        updateValues.expectedAttendance = parsed.data.expectedAttendance;
      }
      if (
        parsed.data.allocatedBudgetCents !== undefined &&
        parsed.data.allocatedBudgetCents !== existing.allocatedBudgetCents
      ) {
        updateValues.estimatedBudgetCents = parsed.data.allocatedBudgetCents;
        updateValues.allocatedBudgetCents = parsed.data.allocatedBudgetCents;
        updateValues.feesStageStatus = 'PENDING_FEES_REVIEW';
        updateValues.feesReviewedBy = null;
        updateValues.feesReviewedAt = null;
        updateValues.feesFeedback = null;
        updateValues.budgetStatus = 'PENDING';
        updateValues.approvedBy = null;
      }
      if (parsed.data.description !== undefined) {
        updateValues.description = parsed.data.description.trim();
      }

      const [updated] = await db
        .update(fests)
        .set(updateValues)
        .where(eq(fests.id, festId))
        .returning();

      const adminNameMap = await getAdminNameMap();

      await recordAuditEvent({
        actorType: 'ADMIN',
        actorId: req.admin!.id,
        actorEmail: req.admin!.email,
        actorName: req.admin!.fullName,
        action: 'FEST_UPDATED',
        module: 'fests',
        outcome: 'SUCCESS',
        targetType: 'fest',
        targetId: updated.id,
        summary: `Updated festival "${updated.name}" (status: ${updated.status}).`,
        metadata: { changedFields: Object.keys(parsed.data), status: updated.status },
        ...extractAuditRequestMeta(req),
      });

      res.json({
        fest: serializeFest(updated, adminNameMap),
      });
    } catch (error) {
      console.error('Update fest error:', error);
      res.status(500).json({ error: 'Failed to update festival.' });
    }
  }
);

// Stage 1: Fees & User Approval team reviews, adjusts, and approves estimated budget before Admin sign-off
festsRouter.post(
  '/:id/fees-review',
  verifyJWT,
  requirePermission(['user:approve']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const parsed = feesReviewSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          code: 'VALIDATION_ERROR',
          error: parsed.error.issues[0]?.message || 'Invalid fees budget review payload.',
        });
        return;
      }

      const festId = String(req.params.id || '');
      const [existing] = await db
        .select()
        .from(fests)
        .where(and(eq(fests.id, festId), isNull(fests.deletedAt)))
        .limit(1);

      if (!existing) {
        res.status(404).json({ error: 'Festival not found.' });
        return;
      }

      const nextBudgetCents =
        parsed.data.allocatedBudgetCents !== undefined
          ? parsed.data.allocatedBudgetCents
          : existing.allocatedBudgetCents;
      const nextFeedback = parsed.data.feedback?.trim() || null;

      // Once Fees & User Approval verifies or updates the budget, move Stage 2 back to PENDING if it was in revision/rejected
      const nextBudgetStatus =
        existing.budgetStatus === 'APPROVED' &&
        nextBudgetCents === existing.allocatedBudgetCents
          ? 'APPROVED'
          : 'PENDING';

      const [updated] = await db
        .update(fests)
        .set({
          allocatedBudgetCents: nextBudgetCents,
          feesStageStatus: 'FEES_APPROVED',
          feesFeedback: nextFeedback,
          feesReviewedBy: req.admin!.id,
          feesReviewedAt: new Date(),
          budgetStatus: nextBudgetStatus,
          approvedBy: nextBudgetStatus === 'APPROVED' ? existing.approvedBy : null,
          updatedAt: new Date(),
        })
        .where(eq(fests.id, festId))
        .returning();

      await recordAuditEvent({
        actorType: 'ADMIN',
        actorId: req.admin!.id,
        actorEmail: req.admin!.email,
        actorName: req.admin!.fullName,
        action: 'FEST_FEES_REVIEWED',
        module: 'finance',
        outcome: 'SUCCESS',
        targetType: 'fest',
        targetId: updated.id,
        summary: `Fees & User Approval verified budget ($${Math.round(updated.allocatedBudgetCents / 100).toLocaleString('en-US')}) for "${updated.name}".`,
        metadata: {
          estimatedBudgetCents: updated.estimatedBudgetCents,
          previousBudgetCents: existing.allocatedBudgetCents,
          allocatedBudgetCents: updated.allocatedBudgetCents,
          feesFeedback: nextFeedback,
          priorBudgetStatus: existing.budgetStatus,
        },
        ...extractAuditRequestMeta(req),
      });

      const adminNameMap = await getAdminNameMap();
      res.json({
        fest: serializeFest(updated, adminNameMap),
      });
    } catch (error) {
      console.error('Fees budget review error:', error);
      res.status(500).json({ error: 'Failed to submit fees budget approval.' });
    }
  }
);

// Stage 2: Admin Final Budget Sign-Off (blocked until Fees & User Approval verifies Stage 1)
festsRouter.post(
  '/:id/approve-budget',
  verifyJWT,
  requirePermission(['budget:approve']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const parsed = budgetDecisionSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          code: 'VALIDATION_ERROR',
          error: parsed.error.issues[0]?.message || 'Invalid budget decision.',
        });
        return;
      }

      const festId = String(req.params.id || '');
      const [existing] = await db
        .select()
        .from(fests)
        .where(and(eq(fests.id, festId), isNull(fests.deletedAt)))
        .limit(1);

      if (!existing) {
        res.status(404).json({ error: 'Festival not found.' });
        return;
      }

      const { decision, feedback } = parsed.data;

      if (decision === 'APPROVED' && existing.feesStageStatus !== 'FEES_APPROVED') {
        await recordAuditEvent({
          actorType: 'ADMIN',
          actorId: req.admin!.id,
          actorEmail: req.admin!.email,
          actorName: req.admin!.fullName,
          action: 'BUDGET_DIRECT_APPROVAL_BLOCKED',
          module: 'finance',
          outcome: 'DENIED',
          targetType: 'fest',
          targetId: existing.id,
          summary: `Blocked direct budget approval for "${existing.name}" because Fees & User Approval has not verified it yet.`,
          metadata: {
            feesStageStatus: existing.feesStageStatus,
            allocatedBudgetCents: existing.allocatedBudgetCents,
          },
          ...extractAuditRequestMeta(req),
        });

        res.status(409).json({
          code: 'FEES_APPROVAL_REQUIRED',
          error:
            'Cannot approve budget directly. Fees & User Approval must approve or adjust the estimated budget first.',
        });
        return;
      }

      const normalizedFeedback =
        decision === 'REVISION_REQUIRED' || decision === 'REJECTED'
          ? feedback?.trim() || null
          : null;

      const nextFeesStageStatus =
        decision === 'REVISION_REQUIRED' ? 'REVISION_REQUESTED' : existing.feesStageStatus;

      const [updated] = await db
        .update(fests)
        .set({
          budgetStatus: decision,
          budgetFeedback: normalizedFeedback,
          feesStageStatus: nextFeesStageStatus,
          approvedBy: decision === 'APPROVED' ? req.admin!.id : null,
          updatedAt: new Date(),
        })
        .where(eq(fests.id, festId))
        .returning();

      await recordAuditEvent({
        actorType: 'ADMIN',
        actorId: req.admin!.id,
        actorEmail: req.admin!.email,
        actorName: req.admin!.fullName,
        action: 'BUDGET_DECISION',
        module: 'finance',
        outcome:
          decision === 'REVISION_REQUIRED' || decision === 'REJECTED' ? 'DENIED' : 'SUCCESS',
        targetType: 'fest',
        targetId: updated.id,
        summary: `Set budget status to ${decision} for "${updated.name}"${normalizedFeedback ? ` — "${normalizedFeedback}"` : '.'}`,
        metadata: {
          decision,
          feesStageStatus: updated.feesStageStatus,
          allocatedBudgetCents: updated.allocatedBudgetCents,
          feedback: normalizedFeedback,
        },
        ...extractAuditRequestMeta(req),
      });

      const adminNameMap = await getAdminNameMap();
      res.json({
        fest: serializeFest(updated, adminNameMap),
      });
    } catch (error) {
      console.error('Budget approval error:', error);
      res.status(500).json({ error: 'Failed to update budget approval.' });
    }
  }
);

// Soft Delete: Require typing "delete" and move festival to Bin
festsRouter.delete(
  '/:id',
  verifyJWT,
  requirePermission(['fest:delete']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const parsed = deleteConfirmationSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({
          code: 'CONFIRMATION_REQUIRED',
          error:
            parsed.error.issues[0]?.message ||
            'Please type "delete" to confirm moving this event to the bin.',
        });
        return;
      }

      const festId = String(req.params.id || '');
      const [updated] = await db
        .update(fests)
        .set({
          deletedAt: new Date(),
          deletedBy: req.admin!.id,
          updatedAt: new Date(),
        })
        .where(and(eq(fests.id, festId), isNull(fests.deletedAt)))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Festival not found or already in bin.' });
        return;
      }

      await recordAuditEvent({
        actorType: 'ADMIN',
        actorId: req.admin!.id,
        actorEmail: req.admin!.email,
        actorName: req.admin!.fullName,
        action: 'FEST_MOVED_TO_BIN',
        module: 'fests',
        outcome: 'SUCCESS',
        targetType: 'fest',
        targetId: updated.id,
        summary: `Moved festival "${updated.name}" (${updated.city}) to Bin.`,
        metadata: { slug: updated.slug },
        ...extractAuditRequestMeta(req),
      });

      const adminNameMap = await getAdminNameMap();
      res.json({
        success: true,
        fest: serializeFest(updated, adminNameMap),
      });
    } catch (error) {
      console.error('Soft delete fest error:', error);
      res.status(500).json({ error: 'Failed to move festival to bin.' });
    }
  }
);

// Recover a festival from Bin
festsRouter.post(
  '/:id/restore',
  verifyJWT,
  requirePermission(['fest:delete', 'fest:update'], 'ANY'),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const festId = String(req.params.id || '');
      const [restored] = await db
        .update(fests)
        .set({
          deletedAt: null,
          deletedBy: null,
          updatedAt: new Date(),
        })
        .where(and(eq(fests.id, festId), isNotNull(fests.deletedAt)))
        .returning();

      if (!restored) {
        res.status(404).json({ error: 'Deleted festival not found in bin.' });
        return;
      }

      await recordAuditEvent({
        actorType: 'ADMIN',
        actorId: req.admin!.id,
        actorEmail: req.admin!.email,
        actorName: req.admin!.fullName,
        action: 'FEST_RESTORED',
        module: 'fests',
        outcome: 'SUCCESS',
        targetType: 'fest',
        targetId: restored.id,
        summary: `Recovered festival "${restored.name}" (${restored.city}) from Bin.`,
        metadata: { slug: restored.slug },
        ...extractAuditRequestMeta(req),
      });

      const adminNameMap = await getAdminNameMap();
      res.json({
        fest: serializeFest(restored, adminNameMap),
      });
    } catch (error) {
      console.error('Restore fest error:', error);
      res.status(500).json({ error: 'Failed to recover festival from bin.' });
    }
  }
);

// Permanent Delete from Bin (also requires typing "delete")
festsRouter.delete(
  '/:id/permanent',
  verifyJWT,
  requirePermission(['fest:delete']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const parsed = deleteConfirmationSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({
          code: 'CONFIRMATION_REQUIRED',
          error:
            parsed.error.issues[0]?.message ||
            'Please type "delete" to permanently delete this event.',
        });
        return;
      }

      const festId = String(req.params.id || '');
      const deleted = await db
        .delete(fests)
        .where(and(eq(fests.id, festId), isNotNull(fests.deletedAt)))
        .returning();

      if (deleted.length === 0) {
        res.status(404).json({ error: 'Festival not found in bin.' });
        return;
      }

      await recordAuditEvent({
        actorType: 'ADMIN',
        actorId: req.admin!.id,
        actorEmail: req.admin!.email,
        actorName: req.admin!.fullName,
        action: 'FEST_PERMANENTLY_DELETED',
        module: 'fests',
        outcome: 'SUCCESS',
        targetType: 'fest',
        targetId: deleted[0].id,
        summary: `Permanently deleted festival "${deleted[0].name}" (${deleted[0].city}) from Bin.`,
        metadata: { slug: deleted[0].slug },
        ...extractAuditRequestMeta(req),
      });

      res.json({ success: true });
    } catch (error) {
      console.error('Permanent delete fest error:', error);
      res.status(500).json({ error: 'Failed to permanently delete festival.' });
    }
  }
);

export { festsRouter };
