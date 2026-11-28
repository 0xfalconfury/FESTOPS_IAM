export type AuditOutcome = 'SUCCESS' | 'DENIED' | 'FAILURE';

export interface AuditLogRecord {
  id: string;
  actorType: string;
  actorId: string | null;
  actorEmail: string;
  actorName: string;
  action: string;
  module: string;
  outcome: AuditOutcome;
  targetType: string | null;
  targetId: string | null;
  summary: string;
  metadata: Record<string, unknown> | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
}

export interface AuditLogStats {
  total: number;
  deniedOrFailed: number;
  last24h: number;
}
