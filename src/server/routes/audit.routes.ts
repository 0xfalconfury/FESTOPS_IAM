import { and, count, desc, eq, gte, ilike, inArray, or, type SQL } from 'drizzle-orm';
import { type Response, Router } from 'express';
import { db } from '../../db/index.ts';
import { auditLogs } from '../../db/schema.ts';
import {
  type AuthenticatedRequest,
  requirePermission,
  verifyJWT,
} from '../middleware/auth.middleware.ts';
import { extractAuditRequestMeta, recordAuditEvent } from '../services/audit.service.ts';

const auditRouter = Router();

const ALLOWED_MODULES = new Set([
  'auth',
  'fests',
  'finance',
  'users',
  'rbac',
  'shifts',
  'audit',
]);

const ALLOWED_OUTCOMES = new Set(['SUCCESS', 'DENIED', 'FAILURE']);

function buildAuditFilters(query: Record<string, unknown>): SQL[] {
  const conditions: SQL[] = [];

  const mod = typeof query.module === 'string' ? query.module.trim().toLowerCase() : '';
  if (mod && mod !== 'all' && ALLOWED_MODULES.has(mod)) {
    conditions.push(eq(auditLogs.module, mod));
  }

  const outcome = typeof query.outcome === 'string' ? query.outcome.trim().toUpperCase() : '';
  if (outcome && outcome !== 'ALL' && ALLOWED_OUTCOMES.has(outcome)) {
    conditions.push(eq(auditLogs.outcome, outcome));
  }

  const search = typeof query.search === 'string' ? query.search.trim() : '';
  if (search.length > 0 && search.length <= 120) {
    const pattern = `%${search}%`;
    const searchExpr = or(
      ilike(auditLogs.actorEmail, pattern),
      ilike(auditLogs.actorName, pattern),
      ilike(auditLogs.action, pattern),
      ilike(auditLogs.summary, pattern),
      ilike(auditLogs.targetType, pattern)
    );
    if (searchExpr) {
      conditions.push(searchExpr);
    }
  }

  return conditions;
}

function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  // Prevent CSV formula injection in spreadsheet clients
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

auditRouter.get(
  '/',
  verifyJWT,
  requirePermission(['audit:read']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const parsedLimit = Number(req.query.limit ?? 100);
      const limit = Number.isFinite(parsedLimit)
        ? Math.min(Math.max(Math.trunc(parsedLimit), 1), 200)
        : 100;

      const conditions = buildAuditFilters(req.query as Record<string, unknown>);
      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

      const rows = await db
        .select()
        .from(auditLogs)
        .where(whereClause)
        .orderBy(desc(auditLogs.createdAt))
        .limit(limit);

      const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);

      const [[totalRow], [deniedRow], [last24hRow]] = await Promise.all([
        db.select({ value: count() }).from(auditLogs),
        db
          .select({ value: count() })
          .from(auditLogs)
          .where(inArray(auditLogs.outcome, ['DENIED', 'FAILURE'])),
        db
          .select({ value: count() })
          .from(auditLogs)
          .where(gte(auditLogs.createdAt, since24h)),
      ]);

      res.json({
        logs: rows.map((row) => ({
          ...row,
          createdAt: row.createdAt.toISOString(),
        })),
        stats: {
          total: Number(totalRow?.value ?? 0),
          deniedOrFailed: Number(deniedRow?.value ?? 0),
          last24h: Number(last24hRow?.value ?? 0),
        },
      });
    } catch (error) {
      console.error('Failed to fetch audit logs:', error);
      res.status(500).json({ error: 'Unable to load security audit logs.' });
    }
  }
);

auditRouter.get(
  '/export',
  verifyJWT,
  requirePermission(['audit:read']),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const conditions = buildAuditFilters(req.query as Record<string, unknown>);
      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

      const rows = await db
        .select()
        .from(auditLogs)
        .where(whereClause)
        .orderBy(desc(auditLogs.createdAt))
        .limit(1000);

      const headers = [
        'Timestamp (UTC)',
        'Outcome',
        'Module',
        'Action',
        'Actor Type',
        'Actor Name',
        'Actor Email',
        'Target Type',
        'Target ID',
        'Summary',
        'IP Address',
        'Metadata JSON',
      ];

      const lines = [
        headers.map(escapeCsvCell).join(','),
        ...rows.map((row) =>
          [
            row.createdAt.toISOString(),
            row.outcome,
            row.module,
            row.action,
            row.actorType,
            row.actorName,
            row.actorEmail,
            row.targetType ?? '',
            row.targetId ?? '',
            row.summary,
            row.ipAddress ?? '',
            row.metadata ? JSON.stringify(row.metadata) : '',
          ]
            .map(escapeCsvCell)
            .join(',')
        ),
      ];

      const meta = extractAuditRequestMeta(req);
      await recordAuditEvent({
        actorType: 'ADMIN',
        actorId: req.admin!.id,
        actorEmail: req.admin!.email,
        actorName: req.admin!.fullName,
        action: 'AUDIT_LOG_EXPORTED',
        module: 'audit',
        outcome: 'SUCCESS',
        targetType: 'audit_logs',
        summary: `Exported ${rows.length} audit log records to CSV.`,
        metadata: {
          exportedCount: rows.length,
          moduleFilter: typeof req.query.module === 'string' ? req.query.module : 'all',
          outcomeFilter: typeof req.query.outcome === 'string' ? req.query.outcome : 'ALL',
        },
        ...meta,
      });

      const dateTag = new Date().toISOString().slice(0, 10);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="festops-audit-logs-${dateTag}.csv"`
      );
      res.send(lines.join('\r\n'));
    } catch (error) {
      console.error('Failed to export audit logs:', error);
      res.status(500).json({ error: 'Unable to export audit logs.' });
    }
  }
);

export { auditRouter };
