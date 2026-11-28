import axios from 'axios';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  MapPin,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button } from '../../components/ui/button.tsx';
import { Input } from '../../components/ui/input.tsx';
import { formatDateTime } from '../../lib/utils.ts';
import { apiClient } from '../auth/api-client.ts';
import { useAuthStore } from '../auth/auth.store.ts';
import { FestRecord } from '../fests/types.ts';
import { CreateShiftModal } from './CreateShiftModal.tsx';
import {
  ShiftAssignmentStatus,
  ShiftsSummaryMetrics,
  ShiftStatus,
  VolunteerShiftRecord,
} from './types.ts';

function formatHours(minutes: number): string {
  const hrs = minutes / 60;
  return `${hrs % 1 === 0 ? hrs.toFixed(0) : hrs.toFixed(1)}h`;
}

function ShiftStatusIndicator({ status }: { status: ShiftStatus }) {
  if (status === 'OPEN') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
        <CheckCircle2 className="h-3.5 w-3.5" />
        Open
      </span>
    );
  }
  if (status === 'COMPLETED') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
        <Clock className="h-3.5 w-3.5" />
        Completed
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700">
      <Clock className="h-3.5 w-3.5" />
      Closed
    </span>
  );
}

function AssignmentStatusLabel({ status }: { status: ShiftAssignmentStatus }) {
  if (status === 'COMPLETED') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
        <CheckCircle2 className="h-3.5 w-3.5" />
        Completed
      </span>
    );
  }
  if (status === 'CHECKED_IN') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700">
        <UserCheck className="h-3.5 w-3.5" />
        Checked In
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-600">
      <Clock className="h-3.5 w-3.5" />
      Assigned
    </span>
  );
}

export function ShiftsPage() {
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const canManage = hasPermission('shift:manage');

  const [shifts, setShifts] = useState<VolunteerShiftRecord[]>([]);
  const [fests, setFests] = useState<FestRecord[]>([]);
  const [summary, setSummary] = useState<ShiftsSummaryMetrics>({
    totalShifts: 0,
    openSlots: 0,
    totalAssignments: 0,
    totalVerifiedMinutes: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | ShiftStatus>('ALL');
  const [expandedShiftId, setExpandedShiftId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [shiftsRes, festsRes] = await Promise.all([
        apiClient.get<{ shifts: VolunteerShiftRecord[]; summary: ShiftsSummaryMetrics }>('/shifts'),
        apiClient.get<{ fests: FestRecord[] }>('/fests'),
      ]);
      setShifts(shiftsRes.data.shifts);
      setSummary(shiftsRes.data.summary);
      setFests(festsRes.data.fests);
      if (shiftsRes.data.shifts.length > 0) {
        setExpandedShiftId((prev) => prev ?? shiftsRes.data.shifts[0].id);
      }
    } catch {
      setError('Unable to load volunteer shifts from the database.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleStatusChange = async (shiftId: string, status: ShiftStatus) => {
    setBusyId(shiftId);
    setFeedback(null);
    setError(null);
    try {
      await apiClient.patch(`/shifts/${shiftId}`, { status });
      setFeedback(`Shift status updated to ${status}.`);
      await loadData();
    } catch (err) {
      if (axios.isAxiosError<{ error?: string }>(err)) {
        setError(err.response?.data?.error || 'Failed to update shift status.');
      } else {
        setError('Failed to update shift status.');
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteShift = async (shiftId: string, title: string) => {
    setBusyId(shiftId);
    setFeedback(null);
    setError(null);
    try {
      await apiClient.delete(`/shifts/${shiftId}`);
      setFeedback(`Removed shift "${title}".`);
      await loadData();
    } catch {
      setError('Failed to delete volunteer shift.');
    } finally {
      setBusyId(null);
    }
  };

  const handleAttendanceUpdate = async (
    assignmentId: string,
    nextStatus: ShiftAssignmentStatus
  ) => {
    setBusyId(assignmentId);
    setFeedback(null);
    setError(null);
    try {
      await apiClient.patch(`/shifts/assignments/${assignmentId}`, { status: nextStatus });
      setFeedback(`Volunteer attendance updated to ${nextStatus.replace('_', ' ')}.`);
      await loadData();
    } catch (err) {
      if (axios.isAxiosError<{ error?: string }>(err)) {
        setError(err.response?.data?.error || 'Failed to update volunteer attendance.');
      } else {
        setError('Failed to update volunteer attendance.');
      }
    } finally {
      setBusyId(null);
    }
  };

  const filteredShifts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return shifts.filter((s) => {
      const matchesStatus = statusFilter === 'ALL' || s.status === statusFilter;
      const matchesQuery =
        !q ||
        s.title.toLowerCase().includes(q) ||
        s.track.toLowerCase().includes(q) ||
        s.festName.toLowerCase().includes(q) ||
        s.location.toLowerCase().includes(q);
      return matchesStatus && matchesQuery;
    });
  }, [shifts, searchQuery, statusFilter]);

  return (
    <div className="space-y-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Volunteer Shifts</h1>
          <p className="mt-1 text-sm text-slate-500">
            Schedule festival crew shifts, enforce slot capacity, and verify volunteer service hours.
          </p>
        </div>

        {canManage && (
          <Button onClick={() => setCreateOpen(true)} className="shrink-0">
            <Plus className="h-4 w-4" />
            Publish Shift
          </Button>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Scheduled Shifts</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {summary.totalShifts}
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Open Crew Slots</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {summary.openSlots}
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Assigned Volunteers</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {summary.totalAssignments}
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Verified Service Hours</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-emerald-700 tabular-nums">
            {formatHours(summary.totalVerifiedMinutes)}
          </p>
        </div>
      </div>

      {feedback && (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {feedback}
        </div>
      )}

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Search + Status Filter Controls */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="flex flex-wrap items-center gap-1 rounded-md border border-slate-200 bg-white p-1">
          {(['ALL', 'OPEN', 'CLOSED', 'COMPLETED'] as const).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(status)}
              className={`rounded px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                statusFilter === status
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              {status === 'ALL' ? 'All Shifts' : status.charAt(0) + status.slice(1).toLowerCase()}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search shifts, tracks, or venues..."
            className="pl-9"
          />
        </div>
      </div>

      {/* Shifts Ledger */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-lg border border-slate-200 bg-white" />
          ))}
        </div>
      ) : filteredShifts.length === 0 ? (
        <div className="rounded-lg border border-slate-200 bg-white px-6 py-16 text-center">
          <Users className="mx-auto h-8 w-8 text-slate-300" />
          <h3 className="mt-3 text-base font-semibold text-slate-900">No volunteer shifts found</h3>
          <p className="mt-1 text-sm text-slate-500">
            Adjust your filter criteria or publish a new crew shift block.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredShifts.map((shift) => {
            const isExpanded = expandedShiftId === shift.id;
            const fillPct = Math.min(100, Math.round((shift.filledCount / shift.capacity) * 100));

            return (
              <div
                key={shift.id}
                className="overflow-hidden rounded-lg border border-slate-200 bg-white"
              >
                <div className="flex flex-col gap-4 p-5 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500">
                      <ShiftStatusIndicator status={shift.status} />
                      <span aria-hidden="true">·</span>
                      <span className="font-medium text-slate-700">{shift.track}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {shift.festName} ({shift.festCity})
                      </span>
                    </div>

                    <h2 className="text-base font-semibold text-slate-900">{shift.title}</h2>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                        <Clock className="h-3.5 w-3.5 text-slate-400" />
                        {formatDateTime(shift.startTime)} — {formatDateTime(shift.endTime)}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5 text-slate-400" />
                        {shift.location}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-4 lg:shrink-0">
                    {/* Capacity Progress */}
                    <div className="w-32">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-500">Capacity</span>
                        <span className="font-mono font-semibold text-slate-900 tabular-nums">
                          {shift.filledCount} / {shift.capacity}
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full bg-slate-900 transition-all duration-300"
                          style={{ width: `${fillPct}%` }}
                        />
                      </div>
                    </div>

                    {canManage && (
                      <select
                        aria-label={`Status for ${shift.title}`}
                        value={shift.status}
                        disabled={busyId === shift.id}
                        onChange={(e) =>
                          handleStatusChange(shift.id, e.target.value as ShiftStatus)
                        }
                        className="h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
                      >
                        <option value="OPEN">Open</option>
                        <option value="CLOSED">Closed</option>
                        <option value="COMPLETED">Completed</option>
                      </select>
                    )}

                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setExpandedShiftId(isExpanded ? null : shift.id)}
                    >
                      Roster ({shift.assignments.length})
                      {isExpanded ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                    </Button>

                    {canManage && (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busyId === shift.id}
                        onClick={() => handleDeleteShift(shift.id, shift.title)}
                        aria-label={`Delete shift ${shift.title}`}
                        className="text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </div>

                {/* Expandable Roster & Attendance Controls */}
                <AnimatePresence initial={false}>
                  {isExpanded && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                      className="overflow-hidden border-t border-slate-100 bg-slate-50/70"
                    >
                      <div className="space-y-4 p-5">
                        <p className="text-xs leading-relaxed text-slate-600">
                          <span className="font-semibold text-slate-800">Briefing: </span>
                          {shift.instructions}
                        </p>

                        {shift.assignments.length === 0 ? (
                          <p className="py-4 text-center text-xs text-slate-500">
                            No approved volunteers have claimed this shift yet.
                          </p>
                        ) : (
                          <div className="overflow-x-auto rounded-md border border-slate-200 bg-white">
                            <table className="w-full text-left text-xs">
                              <thead>
                                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                                  <th className="px-4 py-2.5 font-medium">Volunteer</th>
                                  <th className="px-4 py-2.5 font-medium">Organization</th>
                                  <th className="px-4 py-2.5 font-medium">Attendance</th>
                                  <th className="px-4 py-2.5 font-medium">Verified Time</th>
                                  {canManage && (
                                    <th className="px-4 py-2.5 text-right font-medium">
                                      Operations
                                    </th>
                                  )}
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {shift.assignments.map((assignment) => (
                                  <tr key={assignment.id} className="hover:bg-slate-50/60">
                                    <td className="px-4 py-3">
                                      <p className="font-medium text-slate-900">
                                        {assignment.volunteerName}
                                      </p>
                                      <p className="font-mono text-[11px] text-slate-500">
                                        {assignment.volunteerEmail}
                                      </p>
                                    </td>
                                    <td className="px-4 py-3 text-slate-600">
                                      {assignment.volunteerOrg}
                                    </td>
                                    <td className="px-4 py-3">
                                      <AssignmentStatusLabel status={assignment.status} />
                                    </td>
                                    <td className="px-4 py-3 font-mono text-slate-700 tabular-nums">
                                      {assignment.minutesLogged > 0
                                        ? `${formatHours(assignment.minutesLogged)} (${assignment.minutesLogged}m)`
                                        : '0h'}
                                    </td>
                                    {canManage && (
                                      <td className="px-4 py-3 text-right">
                                        <div className="inline-flex items-center gap-2">
                                          {assignment.status === 'ASSIGNED' && (
                                            <Button
                                              size="sm"
                                              variant="outline"
                                              disabled={busyId === assignment.id}
                                              onClick={() =>
                                                handleAttendanceUpdate(assignment.id, 'CHECKED_IN')
                                              }
                                            >
                                              Check In
                                            </Button>
                                          )}
                                          {assignment.status !== 'COMPLETED' && (
                                            <Button
                                              size="sm"
                                              disabled={busyId === assignment.id}
                                              onClick={() =>
                                                handleAttendanceUpdate(assignment.id, 'COMPLETED')
                                              }
                                            >
                                              Complete Shift
                                            </Button>
                                          )}
                                          {assignment.status !== 'ASSIGNED' && (
                                            <Button
                                              size="sm"
                                              variant="ghost"
                                              disabled={busyId === assignment.id}
                                              onClick={() =>
                                                handleAttendanceUpdate(assignment.id, 'ASSIGNED')
                                              }
                                              title="Reset to Assigned"
                                            >
                                              <RotateCcw className="h-3.5 w-3.5" />
                                            </Button>
                                          )}
                                        </div>
                                      </td>
                                    )}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </div>
      )}

      <CreateShiftModal
        open={createOpen}
        onOpenChange={setCreateOpen}
        fests={fests}
        onCreated={() => {
          setFeedback('New volunteer shift published and visible to approved volunteers.');
          void loadData();
        }}
      />
    </div>
  );
}
