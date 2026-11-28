import type { Request } from 'express';
import { db } from '../../db/index.ts';
import { auditLogs } from '../../db/schema.ts';

export type AuditActorType = 'ADMIN' | 'PARTICIPANT' | 'VOLUNTEER' | 'JUDGE' | 'SYSTEM';
export type AuditOutcome = 'SUCCESS' | 'DENIED' | 'FAILURE';
export type AuditModule =
  | 'auth'
  | 'fests'
  | 'finance'
  | 'users'
  | 'rbac'
  | 'shifts'
  | 'audit';

export interface AuditRequestMeta {
  ipAddress: string;
  userAgent: string;
}

export interface AuditEventInput {
  actorType: AuditActorType;
  actorId?: string | null;
  actorEmail: string;
  actorName: string;
  action: string;
  module: AuditModule;
  outcome?: AuditOutcome;
  targetType?: string | null;
  targetId?: string | null;
  summary: string;
  metadata?: Record<string, unknown> | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordhash',
  'token',
  'accesstoken',
  'refreshtoken',
  'idtoken',
  'secret',
  'authorization',
  'cookie',
]);

function sanitizeValue(value: unknown, depth = 0): unknown {
  if (depth > 3) return '[Truncated]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    return value.length > 300 ? `${value.slice(0, 300)}...` : value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 25).map((item) => sanitizeValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const clean: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEYS.has(key.toLowerCase())) {
        continue;
      }
      clean[key] = sanitizeValue(val, depth + 1);
    }
    return clean;
  }
  return String(value);
}

function sanitizeMetadata(
  metadata?: Record<string, unknown> | null
): Record<string, unknown> | null {
  if (!metadata || Object.keys(metadata).length === 0) return null;
  return sanitizeValue(metadata, 0) as Record<string, unknown>;
}

export function extractAuditRequestMeta(req: Request): AuditRequestMeta {
  const forwardedFor = req.headers['x-forwarded-for'];
  const rawIp =
    typeof forwardedFor === 'string'
      ? forwardedFor.split(',')[0].trim()
      : req.ip || '127.0.0.1';

  return {
    ipAddress: rawIp.slice(0, 64),
    userAgent: (req.headers['user-agent'] || 'Web Client').slice(0, 500),
  };
}

export async function recordAuditEvent(input: AuditEventInput): Promise<void> {
  try {
    await db.insert(auditLogs).values({
      actorType: input.actorType,
      actorId: input.actorId ?? null,
      actorEmail: input.actorEmail.slice(0, 255),
      actorName: input.actorName.slice(0, 150),
      action: input.action.slice(0, 100),
      module: input.module,
      outcome: input.outcome ?? 'SUCCESS',
      targetType: input.targetType ? input.targetType.slice(0, 64) : null,
      targetId: input.targetId ? input.targetId.slice(0, 120) : null,
      summary: input.summary,
      metadata: sanitizeMetadata(input.metadata),
      ipAddress: input.ipAddress ? input.ipAddress.slice(0, 64) : null,
      userAgent: input.userAgent ? input.userAgent.slice(0, 500) : null,
    });
  } catch (error) {
    // Audit write failures must never crash primary API operations
    console.error('Failed to record audit event:', error);
  }
}
