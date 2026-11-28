import { and, asc, count, eq, isNull } from 'drizzle-orm';
import { type Response, Router } from 'express';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import { fests, shiftAssignments, users, volunteerShifts } from '../../db/schema.ts';
import {
  type AuthenticatedRequest,
  requirePermission,
  verifyJWT,
} from '../middleware/auth.middleware.ts';
import { extractAuditRequestMeta, recordAuditEvent } from '../services/audit.service.ts';

const shiftsRouter = Router();

const createShiftSchema = z
  .object({
    festId: z.string().uuid('Select a valid festival.'),
    title: z.string().min(3, 'Shift title must be at least 3 characters.').max(160),
    track: z.string().min(2, 'Crew track is required.').max(100),
    location: z.string().min(2, 'Venue zone or location is required.').max(160),
    startTime: z.string().min(8, 'Start date and time is required.'),
    endTime: z.string().min(8, 'End date and time is required.'),
    capacity: z.coerce.number().int().min(1, 'Capacity must be at least 1.').max(500),
    instructions: z
      .string()
      .min(10, 'Provide brief check-in or gear instructions (min 10 chars).')
      .max(2000),
  })
  .refine(
    (data) => {
      const start = new Date(data.startTime).getTime();
      const end = new Date(data.endTime).getTime();
      return Number.isFinite(start) && Number.isFinite(end) && end > start;
    },
    {
      message: 'Shift end time must be after start time.',
      path: ['endTime'],
    }
  );

const updateShiftSchema = z.object({
  status: z.enum(['OPEN', 'CLOSED', 'COMPLETED']).optional(),
  capacity: z.coerce.number().int().min(1).max(500).optional(),
  location: z.string().min(2).max(160).optional(),
  instructions: z.string().min(10).max(2000).optional(),
});

const updateAssignmentSchema = z.object({
  status: z.enum(['ASSIGNED', 'CHECKED_IN', 'COMPLETED']),
  minutesLogged: z.coerce.number().int().min(0).max(1440).optional(),
  notes: z.string().max(500).optional(),
});

shiftsRouter.get(
  '/',
  verifyJWT,
  requirePermission(['shift:manage', 'fest:read'], 'ANY'),
  async (_req: AuthenticatedRequest, res: Response) => {
    try {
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
          createdAt: volunteerShifts.createdAt,
          updatedAt: volunteerShifts.updatedAt,
        })
        .from(volunteerShifts)
        .innerJoin(fests, eq(volunteerShifts.festId, fests.id))
        .where(isNull(fests.deletedAt))
        .orderBy(asc(volunteerShifts.startTime));

      const assignmentRows = await db
        .select({
          id: shiftAssignments.id,
          shiftId: shiftAssignments.shiftId,
          userId: shiftAssignments.userId,
          volunteerName: users.fullName,
          volunteerEmail: users.email,
          volunteerOrg: users.organization,
          volunteerTrack: users.volunteerTrack,
          status: shiftAssignments.status,
          checkedInAt: shiftAssignments.checkedInAt,
          completedAt: shiftAssignments.completedAt,
          minutesLogged: shiftAssignments.minutesLogged,
          notes: shiftAssignments.notes,
          assignedAt: shiftAssignments.assignedAt,
        })
        .from(shiftAssignments)
        .innerJoin(users, eq(shiftAssignments.userId, users.id))
        .orderBy(asc(shiftAssignments.assignedAt));

      const assignmentsByShift = new Map<string, typeof assignmentRows>();
      for (const row of assignmentRows) {
        const list = assignmentsByShift.get(row.shiftId) ?? [];
        list.push(row);
        assignmentsByShift.set(row.shiftId, list);
      }

      let openSlots = 0;
      let totalAssignments = 0;
      let totalVerifiedMinutes = 0;

      const shifts = shiftRows.map((s) => {
        const roster = assignmentsByShift.get(s.id) ?? [];
        const filledCount = roster.length;
        totalAssignments += filledCount;
        if (s.status === 'OPEN') {
          openSlots += Math.max(0, s.capacity - filledCount);
        }
        for (const member of roster) {
          totalVerifiedMinutes += member.minutesLogged;
        }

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
          filledCount,
          status: s.status,
          instructions: s.instructions,
          createdAt: s.createdAt.toISOString(),
          updatedAt: s.updatedAt.toISOString(),
          assignments: roster.map((a) => ({
            id: a.id,
            shiftId: a.shiftId,
            userId: a.userId,
            volunteerName: a.volunteerName,
            volunteerEmail: a.volunteerEmail,
            volunteerOrg: a.volunteerOrg,
            volunteerTrack: a.volunteerTrack,
            status: a.status,
            checkedInAt: a.checkedInAt ? a.checkedInAt.toISOString() : null,
            completedAt: a.completedAt ? a.completedAt.toISOString() : null,
            minutesLogged: a.minutesLogged,
            notes: a.notes,
            assignedAt: a.assignedAt.toISOString(),
          })),
        };
      });

      res.json({
        shifts,
        summary: {
          totalShifts: shifts.length,
          openSlots,
          totalAssignments,
          totalVerifiedMinutes,
        },
      });
    } catch (error) {
      console.error('Failed to load volunteer shifts:', error);
      res.status(500).json({ error: 'Unable to load volunteer shifts.' });
    }
  }
);

shiftsRouter.post(
  '/',
  verifyJWT,
  requirePermission(['shift:manage']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const parsed = createShiftSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          code: 'VALIDATION_ERROR',
          error: parsed.error.issues[0]?.message || 'Invalid volunteer shift details.',
        });
        return;
      }

      const data = parsed.data;
      const [festRow] = await db
        .select({ id: fests.id, name: fests.name, city: fests.city })
        .from(fests)
        .where(and(eq(fests.id, data.festId), isNull(fests.deletedAt)))
        .limit(1);

      if (!festRow) {
        res.status(404).json({ error: 'Selected festival was not found.' });
        return;
      }

      const [created] = await db
        .insert(volunteerShifts)
        .values({
          festId: data.festId,
          title: data.title.trim(),
          track: data.track.trim(),
          location: data.location.trim(),
          startTime: new Date(data.startTime),
          endTime: new Date(data.endTime),
          capacity: data.capacity,
          status: 'OPEN',
          instructions: data.instructions.trim(),
          createdBy: req.admin!.id,
        })
        .returning();

      const meta = extractAuditRequestMeta(req);
      await recordAuditEvent({
        actorType: 'ADMIN',
        actorId: req.admin!.id,
        actorEmail: req.admin!.email,
        actorName: req.admin!.fullName,
        action: 'SHIFT_CREATED',
        module: 'shifts',
        outcome: 'SUCCESS',
        targetType: 'volunteer_shift',
        targetId: created.id,
        summary: `Published shift "${created.title}" (${created.track}, cap ${created.capacity}) for ${festRow.name}.`,
        metadata: {
          festId: festRow.id,
          festName: festRow.name,
          track: created.track,
          capacity: created.capacity,
          location: created.location,
        },
        ...meta,
      });

      res.status(201).json({
        shift: {
          ...created,
          festName: festRow.name,
          festCity: festRow.city,
          filledCount: 0,
          assignments: [],
          startTime: created.startTime.toISOString(),
          endTime: created.endTime.toISOString(),
          createdAt: created.createdAt.toISOString(),
          updatedAt: created.updatedAt.toISOString(),
        },
      });
    } catch (error) {
      console.error('Create shift error:', error);
      res.status(500).json({ error: 'Failed to publish volunteer shift.' });
    }
  }
);

shiftsRouter.patch(
  '/:id',
  verifyJWT,
  requirePermission(['shift:manage']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const parsed = updateShiftSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          code: 'VALIDATION_ERROR',
          error: parsed.error.issues[0]?.message || 'Invalid shift update payload.',
        });
        return;
      }

      const shiftId = String(req.params.id || '');
      const [existing] = await db
        .select()
        .from(volunteerShifts)
        .where(eq(volunteerShifts.id, shiftId))
        .limit(1);

      if (!existing) {
        res.status(404).json({ error: 'Volunteer shift not found.' });
        return;
      }

      if (typeof parsed.data.capacity === 'number') {
        const [{ value: assignedCount }] = await db
          .select({ value: count() })
          .from(shiftAssignments)
          .where(eq(shiftAssignments.shiftId, shiftId));

        if (parsed.data.capacity < Number(assignedCount)) {
          res.status(400).json({
            error: `Capacity cannot be lower than the ${assignedCount} currently assigned volunteer(s).`,
          });
          return;
        }
      }

      const [updated] = await db
        .update(volunteerShifts)
        .set({
          ...parsed.data,
          updatedAt: new Date(),
        })
        .where(eq(volunteerShifts.id, shiftId))
        .returning();

      const meta = extractAuditRequestMeta(req);
      await recordAuditEvent({
        actorType: 'ADMIN',
        actorId: req.admin!.id,
        actorEmail: req.admin!.email,
        actorName: req.admin!.fullName,
        action: 'SHIFT_UPDATED',
        module: 'shifts',
        outcome: 'SUCCESS',
        targetType: 'volunteer_shift',
        targetId: updated.id,
        summary: `Updated shift "${updated.title}" (status: ${updated.status}, capacity: ${updated.capacity}).`,
        metadata: {
          previousStatus: existing.status,
          nextStatus: updated.status,
          capacity: updated.capacity,
        },
        ...meta,
      });

      res.json({
        shift: {
          ...updated,
          startTime: updated.startTime.toISOString(),
          endTime: updated.endTime.toISOString(),
          createdAt: updated.createdAt.toISOString(),
          updatedAt: updated.updatedAt.toISOString(),
        },
      });
    } catch (error) {
      console.error('Update shift error:', error);
      res.status(500).json({ error: 'Failed to update volunteer shift.' });
    }
  }
);

shiftsRouter.delete(
  '/:id',
  verifyJWT,
  requirePermission(['shift:manage']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const shiftId = String(req.params.id || '');
      const [deleted] = await db
        .delete(volunteerShifts)
        .where(eq(volunteerShifts.id, shiftId))
        .returning();

      if (!deleted) {
        res.status(404).json({ error: 'Volunteer shift not found.' });
        return;
      }

      const meta = extractAuditRequestMeta(req);
      await recordAuditEvent({
        actorType: 'ADMIN',
        actorId: req.admin!.id,
        actorEmail: req.admin!.email,
        actorName: req.admin!.fullName,
        action: 'SHIFT_DELETED',
        module: 'shifts',
        outcome: 'SUCCESS',
        targetType: 'volunteer_shift',
        targetId: deleted.id,
        summary: `Removed volunteer shift "${deleted.title}" (${deleted.track}).`,
        metadata: {
          title: deleted.title,
          track: deleted.track,
        },
        ...meta,
      });

      res.json({ success: true });
    } catch (error) {
      console.error('Delete shift error:', error);
      res.status(500).json({ error: 'Failed to delete volunteer shift.' });
    }
  }
);

shiftsRouter.patch(
  '/assignments/:assignmentId',
  verifyJWT,
  requirePermission(['shift:manage']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const parsed = updateAssignmentSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          code: 'VALIDATION_ERROR',
          error: parsed.error.issues[0]?.message || 'Invalid attendance update.',
        });
        return;
      }

      const assignmentId = String(req.params.assignmentId || '');
      const [existing] = await db
        .select({
          assignment: shiftAssignments,
          shift: volunteerShifts,
          volunteerName: users.fullName,
          volunteerEmail: users.email,
        })
        .from(shiftAssignments)
        .innerJoin(volunteerShifts, eq(shiftAssignments.shiftId, volunteerShifts.id))
        .innerJoin(users, eq(shiftAssignments.userId, users.id))
        .where(eq(shiftAssignments.id, assignmentId))
        .limit(1);

      if (!existing) {
        res.status(404).json({ error: 'Shift assignment not found.' });
        return;
      }

      const now = new Date();
      const shiftDurationMinutes = Math.max(
        30,
        Math.round(
          (existing.shift.endTime.getTime() - existing.shift.startTime.getTime()) / 60000
        )
      );

      let checkedInAt = existing.assignment.checkedInAt;
      let completedAt = existing.assignment.completedAt;
      let minutesLogged = existing.assignment.minutesLogged;

      if (parsed.data.status === 'ASSIGNED') {
        checkedInAt = null;
        completedAt = null;
        minutesLogged = 0;
      } else if (parsed.data.status === 'CHECKED_IN') {
        checkedInAt = existing.assignment.checkedInAt ?? now;
        completedAt = null;
        if (typeof parsed.data.minutesLogged === 'number') {
          minutesLogged = parsed.data.minutesLogged;
        }
      } else if (parsed.data.status === 'COMPLETED') {
        checkedInAt = existing.assignment.checkedInAt ?? now;
        completedAt = now;
        minutesLogged =
          typeof parsed.data.minutesLogged === 'number'
            ? parsed.data.minutesLogged
            : Math.min(shiftDurationMinutes, 1440);
      }

      const [updated] = await db
        .update(shiftAssignments)
        .set({
          status: parsed.data.status,
          checkedInAt,
          completedAt,
          minutesLogged,
          notes:
            parsed.data.notes !== undefined
              ? parsed.data.notes.trim() || null
              : existing.assignment.notes,
        })
        .where(eq(shiftAssignments.id, assignmentId))
        .returning();

      const meta = extractAuditRequestMeta(req);
      await recordAuditEvent({
        actorType: 'ADMIN',
        actorId: req.admin!.id,
        actorEmail: req.admin!.email,
        actorName: req.admin!.fullName,
        action: 'SHIFT_ATTENDANCE_UPDATED',
        module: 'shifts',
        outcome: 'SUCCESS',
        targetType: 'shift_assignment',
        targetId: updated.id,
        summary: `Marked ${existing.volunteerName} as ${updated.status} on "${existing.shift.title}" (${updated.minutesLogged} min logged).`,
        metadata: {
          shiftId: existing.shift.id,
          shiftTitle: existing.shift.title,
          volunteerEmail: existing.volunteerEmail,
          previousStatus: existing.assignment.status,
          nextStatus: updated.status,
          minutesLogged: updated.minutesLogged,
        },
        ...meta,
      });

      res.json({
        assignment: {
          ...updated,
          checkedInAt: updated.checkedInAt ? updated.checkedInAt.toISOString() : null,
          completedAt: updated.completedAt ? updated.completedAt.toISOString() : null,
          assignedAt: updated.assignedAt.toISOString(),
        },
      });
    } catch (error) {
      console.error('Update assignment error:', error);
      res.status(500).json({ error: 'Failed to update volunteer attendance.' });
    }
  }
);

export { shiftsRouter };
