import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { Fragment, useCallback, useEffect, useState } from 'react';
import { Button } from '../../components/ui/button.tsx';
import { Input } from '../../components/ui/input.tsx';
import { formatDateTime } from '../../lib/utils.ts';
import { apiClient } from '../auth/api-client.ts';
import { AuditLogRecord, AuditLogStats, AuditOutcome } from './types.ts';

const MODULE_TABS = [
  { id: 'all', label: 'All Events' },
  { id: 'auth', label: 'Auth' },
  { id: 'fests', label: 'Fests' },
  { id: 'finance', label: 'Finance' },
  { id: 'users', label: 'Approvals' },
  { id: 'rbac', label: 'RBAC' },
  { id: 'shifts', label: 'Shifts' },
  { id: 'audit', label: 'Audit' },
] as const;

function OutcomeIndicator({ outcome }: { outcome: AuditOutcome }) {
  if (outcome === 'SUCCESS') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
        <CheckCircle2 className="h-3.5 w-3.5" />
        Success
      </span>
    );
  }
  if (outcome === 'DENIED') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700">
        <ShieldAlert className="h-3.5 w-3.5" />
        Denied
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700">
      <AlertTriangle className="h-3.5 w-3.5" />
      Failure
    </span>
  );
}

export function AuditLogsPage() {
  const [logs, setLogs] = useState<AuditLogRecord[]>([]);
  const [stats, setStats] = useState<AuditLogStats>({
    total: 0,
    deniedOrFailed: 0,
    last24h: 0,
  });
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [moduleFilter, setModuleFilter] = useState<string>('all');
  const [outcomeFilter, setOutcomeFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params: Record<string, string | number> = { limit: 150 };
      if (moduleFilter !== 'all') params.module = moduleFilter;
      if (outcomeFilter !== 'ALL') params.outcome = outcomeFilter;
      if (searchQuery.trim()) params.search = searchQuery.trim();

      const res = await apiClient.get<{ logs: AuditLogRecord[]; stats: AuditLogStats }>('/audit', {
        params,
      });
      setLogs(res.data.logs);
      setStats(res.data.stats);
    } catch {
      setError('Unable to load immutable audit trail.');
    } finally {
      setLoading(false);
    }
  }, [moduleFilter, outcomeFilter, searchQuery]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadLogs();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [loadLogs]);

  const handleExportCsv = async () => {
    setExporting(true);
    setError(null);
    try {
      const params: Record<string, string> = {};
      if (moduleFilter !== 'all') params.module = moduleFilter;
      if (outcomeFilter !== 'ALL') params.outcome = outcomeFilter;
      if (searchQuery.trim()) params.search = searchQuery.trim();

      const res = await apiClient.get<Blob>('/audit/export', {
        params,
        responseType: 'blob',
      });

      const blobUrl = URL.createObjectURL(res.data);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = `festops-audit-logs-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(blobUrl);
      void loadLogs();
    } catch {
      setError('Unable to export CSV ledger.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Audit Logs</h1>
          <p className="mt-1 text-sm text-slate-500">
            Append-only PostgreSQL security and operations ledger across authentication, RBAC,
            approvals, and shifts.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Button variant="outline" size="sm" onClick={() => void loadLogs()} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button size="sm" onClick={() => void handleExportCsv()} disabled={exporting}>
            <Download className="h-3.5 w-3.5" />
            {exporting ? 'Exporting...' : 'Export CSV'}
          </Button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Recorded Events</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {stats.total}
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Events in Last 24h</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {stats.last24h}
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Denied / Failed Attempts</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-amber-700 tabular-nums">
            {stats.deniedOrFailed}
          </p>
        </div>
      </div>

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Filter Toolbar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1 rounded-md border border-slate-200 bg-white p-1">
          {MODULE_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setModuleFilter(tab.id)}
              className={`rounded px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                moduleFilter === tab.id
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <select
            aria-label="Filter by outcome"
            value={outcomeFilter}
            onChange={(e) => setOutcomeFilter(e.target.value)}
            className="h-10 rounded-md border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
          >
            <option value="ALL">All Outcomes</option>
            <option value="SUCCESS">Success Only</option>
            <option value="DENIED">Denied Only</option>
            <option value="FAILURE">Failure Only</option>
          </select>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search actor, action, or summary..."
              className="pl-9"
            />
          </div>
        </div>
      </div>

      {/* Audit Ledger Table */}
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        {loading && logs.length === 0 ? (
          <div className="space-y-2 p-6">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-12 animate-pulse rounded bg-slate-100" />
            ))}
          </div>
        ) : logs.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <ShieldCheck className="mx-auto h-8 w-8 text-slate-300" />
            <h3 className="mt-3 text-base font-semibold text-slate-900">
              No matching audit events
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              Try widening your module, outcome, or search filter.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <th className="px-4 py-3 font-medium">Timestamp</th>
                  <th className="px-4 py-3 font-medium">Actor</th>
                  <th className="px-4 py-3 font-medium">Action / Module</th>
                  <th className="px-4 py-3 font-medium">Outcome</th>
                  <th className="px-4 py-3 font-medium">Summary</th>
                  <th className="px-4 py-3 text-right font-medium">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((entry) => {
                  const isOpen = expandedId === entry.id;
                  return (
                    <Fragment key={entry.id}>
                      <tr className="hover:bg-slate-50/70">
                        <td className="px-4 py-3.5 font-mono text-[11px] text-slate-600 whitespace-nowrap tabular-nums">
                          {formatDateTime(entry.createdAt)}
                        </td>
                        <td className="px-4 py-3.5">
                          <p className="font-medium text-slate-900">{entry.actorName}</p>
                          <p className="font-mono text-[11px] text-slate-500">
                            {entry.actorType} · {entry.actorEmail}
                          </p>
                        </td>
                        <td className="px-4 py-3.5">
                          <p className="font-mono text-[11px] font-semibold text-slate-900">
                            {entry.action}
                          </p>
                          <p className="text-[11px] text-slate-500">{entry.module}</p>
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          <OutcomeIndicator outcome={entry.outcome} />
                        </td>
                        <td className="max-w-md px-4 py-3.5 text-slate-700">{entry.summary}</td>
                        <td className="px-4 py-3.5 text-right">
                          <button
                            type="button"
                            onClick={() => setExpandedId(isOpen ? null : entry.id)}
                            className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                            aria-label="Inspect event metadata"
                          >
                            {isOpen ? (
                              <>
                                Hide <ChevronUp className="h-3.5 w-3.5" />
                              </>
                            ) : (
                              <>
                                Inspect <ChevronDown className="h-3.5 w-3.5" />
                              </>
                            )}
                          </button>
                        </td>
                      </tr>

                      {isOpen && (
                        <tr className="bg-slate-50/80">
                          <td colSpan={6} className="px-5 py-4">
                            <div className="grid gap-4 text-xs sm:grid-cols-3">
                              <div>
                                <p className="font-medium text-slate-500">Target Entity</p>
                                <p className="mt-1 font-mono text-slate-800">
                                  {entry.targetType || '—'}
                                  {entry.targetId ? ` / ${entry.targetId}` : ''}
                                </p>
                              </div>
                              <div>
                                <p className="font-medium text-slate-500">Source IP</p>
                                <p className="mt-1 font-mono text-slate-800 tabular-nums">
                                  {entry.ipAddress || '—'}
                                </p>
                              </div>
                              <div>
                                <p className="font-medium text-slate-500">Client Agent</p>
                                <p className="mt-1 truncate text-slate-700">
                                  {entry.userAgent || '—'}
                                </p>
                              </div>
                            </div>

                            {entry.metadata && Object.keys(entry.metadata).length > 0 && (
                              <div className="mt-3 border-t border-slate-200 pt-3">
                                <p className="font-medium text-slate-500">Sanitized Event Payload</p>
                                <pre className="mt-1.5 overflow-x-auto rounded-md border border-slate-200 bg-white p-3 font-mono text-[11px] text-slate-700">
                                  {JSON.stringify(entry.metadata, null, 2)}
                                </pre>
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
