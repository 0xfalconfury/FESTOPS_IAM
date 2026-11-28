import axios from 'axios';
import {
  AlertTriangle,
  ArchiveRestore,
  Calendar,
  CheckCircle2,
  Clock,
  Pencil,
  Plus,
  Search,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button } from '../../components/ui/button.tsx';
import { Dialog } from '../../components/ui/dialog.tsx';
import { Input, Label } from '../../components/ui/input.tsx';
import { formatCurrencyCents, formatDateShort, formatDateTime } from '../../lib/utils.ts';
import { apiClient } from '../auth/api-client.ts';
import { useAuthStore } from '../auth/auth.store.ts';
import { CreateFestModal } from './CreateFestModal.tsx';
import { EditFestModal } from './EditFestModal.tsx';
import { FestRecord } from './types.ts';

type StatusFilter = 'ALL' | 'ACTIVE' | 'PLANNING' | 'COMPLETED' | 'BIN';

interface DeleteModalState {
  fest: FestRecord;
  mode: 'soft' | 'permanent';
}

function FestThumbnail({ url, name }: { url: string | null; name: string }) {
  const [failed, setFailed] = useState(false);

  if (!url || failed) {
    return (
      <div className="flex h-12 w-16 shrink-0 items-center justify-center rounded border border-slate-200 bg-gradient-to-br from-slate-100 to-slate-200 text-slate-500">
        <Calendar className="h-4 w-4" />
      </div>
    );
  }

  return (
    <img
      src={url}
      alt={name}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="h-12 w-16 shrink-0 rounded border border-slate-200 object-cover"
    />
  );
}

function BudgetStateLabel({ fest }: { fest: FestRecord }) {
  if (fest.budgetStatus === 'APPROVED') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
        <CheckCircle2 className="h-3.5 w-3.5" />
        Approved
      </span>
    );
  }
  if (fest.budgetStatus === 'REJECTED') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700">
        <XCircle className="h-3.5 w-3.5" />
        Rejected
      </span>
    );
  }
  if (fest.budgetStatus === 'REVISION_REQUIRED') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700">
        <AlertTriangle className="h-3.5 w-3.5" />
        Revision Sent to Fees
      </span>
    );
  }
  if (fest.feesStageStatus === 'FEES_APPROVED') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-700">
        <Clock className="h-3.5 w-3.5" />
        Fees Approved · Awaiting Admin
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
      <Clock className="h-3.5 w-3.5" />
      Awaiting Fees Review
    </span>
  );
}

export function FestsPage() {
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const canCreate = hasPermission('fest:create');
  const canUpdate = hasPermission('fest:update');
  const canDelete = hasPermission('fest:delete');

  const [fests, setFests] = useState<FestRecord[]>([]);
  const [binFests, setBinFests] = useState<FestRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [createOpen, setCreateOpen] = useState(false);
  const [editingFest, setEditingFest] = useState<FestRecord | null>(null);
  const [deleteModal, setDeleteModal] = useState<DeleteModalState | null>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  const loadFests = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [activeRes, binRes] = await Promise.all([
        apiClient.get<{ fests: FestRecord[] }>('/fests'),
        apiClient.get<{ fests: FestRecord[] }>('/fests/bin'),
      ]);
      setFests(activeRes.data.fests);
      setBinFests(binRes.data.fests);
    } catch {
      setError('Unable to retrieve festival operations directory.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFests();
  }, [loadFests]);

  const handleStatusChange = async (festId: string, nextStatus: FestRecord['status']) => {
    setError(null);
    try {
      const res = await apiClient.patch<{ fest: FestRecord }>(`/fests/${festId}`, {
        status: nextStatus,
      });
      setFests((prev) => prev.map((f) => (f.id === festId ? res.data.fest : f)));
    } catch {
      setError('Failed to update festival status.');
    }
  };

  const openDeleteModal = (fest: FestRecord, mode: 'soft' | 'permanent') => {
    setDeleteModal({ fest, mode });
    setDeleteConfirmText('');
    setDeleteError(null);
  };

  const handleConfirmDelete = async () => {
    if (!deleteModal) return;
    if (deleteConfirmText.trim().toLowerCase() !== 'delete') {
      setDeleteError('Type "delete" to confirm.');
      return;
    }

    setDeleteBusy(true);
    setDeleteError(null);
    setBanner(null);
    setError(null);
    try {
      if (deleteModal.mode === 'soft') {
        const res = await apiClient.delete<{ fest: FestRecord }>(`/fests/${deleteModal.fest.id}`, {
          data: { confirmText: deleteConfirmText.trim() },
        });
        setFests((prev) => prev.filter((f) => f.id !== deleteModal.fest.id));
        setBinFests((prev) => [res.data.fest, ...prev]);
        setBanner(`Moved "${deleteModal.fest.name}" to the Bin. You can recover it anytime.`);
      } else {
        await apiClient.delete(`/fests/${deleteModal.fest.id}/permanent`, {
          data: { confirmText: deleteConfirmText.trim() },
        });
        setBinFests((prev) => prev.filter((f) => f.id !== deleteModal.fest.id));
        setBanner(`Permanently deleted "${deleteModal.fest.name}".`);
      }
      setDeleteModal(null);
      setDeleteConfirmText('');
    } catch (err) {
      const msg = axios.isAxiosError<{ error?: string }>(err)
        ? err.response?.data?.error || 'Failed to delete festival record.'
        : 'Failed to delete festival record.';
      setDeleteError(msg);
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleRestore = async (fest: FestRecord) => {
    setRestoringId(fest.id);
    setError(null);
    setBanner(null);
    try {
      const res = await apiClient.post<{ fest: FestRecord }>(`/fests/${fest.id}/restore`);
      setBinFests((prev) => prev.filter((f) => f.id !== fest.id));
      setFests((prev) => [res.data.fest, ...prev]);
      setBanner(`Recovered "${fest.name}" back to the Festival Directory.`);
    } catch {
      setError('Failed to recover festival from Bin.');
    } finally {
      setRestoringId(null);
    }
  };

  const filteredFests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const sourceList = statusFilter === 'BIN' ? binFests : fests;
    return sourceList.filter((fest) => {
      const matchesStatus =
        statusFilter === 'ALL' || statusFilter === 'BIN' || fest.status === statusFilter;
      const matchesQuery =
        !q ||
        fest.name.toLowerCase().includes(q) ||
        fest.city.toLowerCase().includes(q) ||
        fest.venue.toLowerCase().includes(q) ||
        fest.category.toLowerCase().includes(q);
      return matchesStatus && matchesQuery;
    });
  }, [fests, binFests, searchQuery, statusFilter]);

  const totalBudgetCents = useMemo(
    () => fests.reduce((acc, item) => acc + item.allocatedBudgetCents, 0),
    [fests]
  );
  const totalAttendance = useMemo(
    () => fests.reduce((acc, item) => acc + item.expectedAttendance, 0),
    [fests]
  );
  const approvedCount = useMemo(
    () => fests.filter((item) => item.budgetStatus === 'APPROVED').length,
    [fests]
  );

  const isBinView = statusFilter === 'BIN';
  const canConfirmDelete = deleteConfirmText.trim().toLowerCase() === 'delete';

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Festival Operations Directory
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Manage scheduled festivals, venue capacities, two-stage budget approvals, and bin recovery.
          </p>
        </div>

        {canCreate && (
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" />
            Create Festival
          </Button>
        )}
      </div>

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-1 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <div className="px-6 py-4">
          <p className="text-xs font-medium text-slate-500">Scheduled Festivals</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {fests.length}
          </p>
        </div>
        <div className="px-6 py-4">
          <p className="text-xs font-medium text-slate-500">Combined Expected Attendance</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {totalAttendance.toLocaleString('en-US')}
          </p>
        </div>
        <div className="px-6 py-4">
          <p className="text-xs font-medium text-slate-500">
            Allocated Portfolio Budget ({approvedCount}/{fests.length} Approved)
          </p>
          <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {formatCurrencyCents(totalBudgetCents)}
          </p>
        </div>
      </div>

      {banner && (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {banner}
        </div>
      )}

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Search and Segmented Filter Controls */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter by festival, city, or venue..."
            className="pl-9"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
          {(['ALL', 'ACTIVE', 'PLANNING', 'COMPLETED', 'BIN'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setStatusFilter(tab)}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                statusFilter === tab
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab === 'BIN' && <Trash2 className="h-3.5 w-3.5" />}
              {tab === 'ALL'
                ? 'All Fests'
                : tab === 'ACTIVE'
                  ? 'Active'
                  : tab === 'PLANNING'
                    ? 'Planning'
                    : tab === 'COMPLETED'
                      ? 'Completed'
                      : `Bin (${binFests.length})`}
            </button>
          ))}
        </div>
      </div>

      {/* High-Density Festival Table / Bin Table */}
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        {loading ? (
          <div className="space-y-3 p-6">
            {[1, 2, 3].map((idx) => (
              <div key={idx} className="h-14 animate-pulse rounded bg-slate-100" />
            ))}
          </div>
        ) : filteredFests.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            {isBinView ? (
              <>
                <Trash2 className="h-8 w-8 text-slate-300" />
                <h3 className="mt-3 text-sm font-semibold text-slate-900">Bin is empty</h3>
                <p className="mt-1 max-w-sm text-xs text-slate-500">
                  Deleted festivals are placed here so authorized admins can recover or permanently purge them.
                </p>
              </>
            ) : (
              <>
                <Calendar className="h-8 w-8 text-slate-300" />
                <h3 className="mt-3 text-sm font-semibold text-slate-900">No festivals matched</h3>
                <p className="mt-1 max-w-sm text-xs text-slate-500">
                  Adjust your search filter or provision a new festival entry to populate this ledger.
                </p>
                {canCreate && (
                  <Button className="mt-4" size="sm" onClick={() => setCreateOpen(true)}>
                    <Plus className="h-4 w-4" />
                    Create First Festival
                  </Button>
                )}
              </>
            )}
          </div>
        ) : isBinView ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-6 py-3">Deleted Festival</th>
                  <th className="px-6 py-3">Schedule & Location</th>
                  <th className="px-6 py-3 text-right">Budget</th>
                  <th className="px-6 py-3">Moved to Bin</th>
                  {(canUpdate || canDelete) && <th className="px-6 py-3 text-right">Recovery Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredFests.map((fest) => (
                  <tr key={fest.id} className="hover:bg-slate-50/70">
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-3.5">
                        <FestThumbnail url={fest.coverImageUrl} name={fest.name} />
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-slate-900">{fest.name}</p>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {fest.category} · Created by {fest.creatorName}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <p className="text-xs font-medium text-slate-900">
                        {fest.venue}, {fest.city}
                      </p>
                      <p className="mt-0.5 font-mono text-xs text-slate-500 tabular-nums">
                        {formatDateShort(fest.startDate)} – {formatDateShort(fest.endDate)}
                      </p>
                    </td>
                    <td className="px-6 py-4 text-right font-mono text-xs font-medium text-slate-900 tabular-nums whitespace-nowrap">
                      {formatCurrencyCents(fest.allocatedBudgetCents)}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <p className="font-mono text-xs text-slate-700 tabular-nums">
                        {fest.deletedAt ? formatDateTime(fest.deletedAt) : '—'}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        By {fest.deletedByName || 'Administrator'}
                      </p>
                    </td>
                    {(canUpdate || canDelete) && (
                      <td className="px-6 py-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={restoringId === fest.id}
                            onClick={() => void handleRestore(fest)}
                          >
                            <ArchiveRestore className="h-3.5 w-3.5" />
                            {restoringId === fest.id ? 'Recovering...' : 'Recover'}
                          </Button>
                          {canDelete && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => openDeleteModal(fest, 'permanent')}
                              className="text-red-600 hover:bg-red-50 hover:text-red-700"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Purge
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
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-6 py-3">Festival</th>
                  <th className="px-6 py-3">Schedule & Location</th>
                  <th className="px-6 py-3 text-right">Capacity</th>
                  <th className="px-6 py-3 text-right">Budget</th>
                  <th className="px-6 py-3">Budget Review</th>
                  <th className="px-6 py-3">Operations Status</th>
                  {(canUpdate || canDelete) && <th className="px-6 py-3 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredFests.map((fest) => (
                  <tr key={fest.id} className="hover:bg-slate-50/70">
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-3.5">
                        <FestThumbnail url={fest.coverImageUrl} name={fest.name} />
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-slate-900">{fest.name}</p>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {fest.category}
                            <span className="mx-1.5 text-slate-300">·</span>
                            Created by {fest.creatorName}
                          </p>
                        </div>
                      </div>
                    </td>

                    <td className="px-6 py-4 whitespace-nowrap">
                      <p className="text-xs font-medium text-slate-900">
                        {fest.venue}, {fest.city}
                      </p>
                      <p className="mt-0.5 font-mono text-xs text-slate-500 tabular-nums">
                        {formatDateShort(fest.startDate)} – {formatDateShort(fest.endDate)}
                      </p>
                    </td>

                    <td className="px-6 py-4 text-right font-mono text-xs font-medium text-slate-900 tabular-nums whitespace-nowrap">
                      {fest.expectedAttendance.toLocaleString('en-US')}
                    </td>

                    <td className="px-6 py-4 text-right font-mono text-xs font-medium text-slate-900 tabular-nums whitespace-nowrap">
                      <p>{formatCurrencyCents(fest.allocatedBudgetCents)}</p>
                      {fest.estimatedBudgetCents > 0 &&
                        fest.estimatedBudgetCents !== fest.allocatedBudgetCents && (
                          <p className="mt-0.5 text-[11px] font-normal text-slate-400 line-through">
                            Est. {formatCurrencyCents(fest.estimatedBudgetCents)}
                          </p>
                        )}
                    </td>

                    <td className="px-6 py-4">
                      <BudgetStateLabel fest={fest} />
                      {fest.budgetFeedback && (
                        <p
                          className="mt-1 max-w-[220px] truncate text-[11px] text-slate-500"
                          title={fest.budgetFeedback}
                        >
                          {fest.budgetFeedback}
                        </p>
                      )}
                    </td>

                    <td className="px-6 py-4 whitespace-nowrap">
                      {canUpdate ? (
                        <select
                          aria-label={`Change operational status for ${fest.name}`}
                          value={fest.status}
                          onChange={(e) =>
                            handleStatusChange(fest.id, e.target.value as FestRecord['status'])
                          }
                          className="h-8 rounded border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
                        >
                          <option value="DRAFT">Draft</option>
                          <option value="PLANNING">Planning</option>
                          <option value="ACTIVE">Active</option>
                          <option value="COMPLETED">Completed</option>
                          <option value="ARCHIVED">Archived</option>
                        </select>
                      ) : (
                        <span className="text-xs font-medium text-slate-700">{fest.status}</span>
                      )}
                    </td>

                    {(canUpdate || canDelete) && (
                      <td className="px-6 py-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {canUpdate && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setEditingFest(fest)}
                              aria-label={`Edit ${fest.name}`}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              Edit
                            </Button>
                          )}
                          {canDelete && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => openDeleteModal(fest, 'soft')}
                              className="text-red-600 hover:bg-red-50 hover:text-red-700"
                              aria-label={`Delete ${fest.name}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Delete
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

      {/* Type "delete" Confirmation Modal */}
      <Dialog
        open={Boolean(deleteModal)}
        onOpenChange={(open) => {
          if (!open && !deleteBusy) {
            setDeleteModal(null);
            setDeleteConfirmText('');
            setDeleteError(null);
          }
        }}
        title={
          deleteModal?.mode === 'permanent'
            ? 'Permanently Delete Festival'
            : 'Move Festival to Bin'
        }
        description={
          deleteModal?.mode === 'permanent'
            ? `This will permanently remove "${deleteModal.fest.name}" and cannot be undone.`
            : deleteModal
              ? `"${deleteModal.fest.name}" will be moved to the Bin and hidden from active schedules. You can recover it later from the Bin tab.`
              : undefined
        }
      >
        <div className="space-y-4">
          {deleteError && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
              {deleteError}
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="delete-confirm-input">
              Type <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-red-700">delete</code> to confirm
            </Label>
            <Input
              id="delete-confirm-input"
              value={deleteConfirmText}
              onChange={(e) => setDeleteConfirmText(e.target.value)}
              placeholder="delete"
              autoComplete="off"
              autoFocus
            />
          </div>

          <div className="flex justify-end gap-3 border-t border-slate-100 pt-4">
            <Button
              type="button"
              variant="outline"
              disabled={deleteBusy}
              onClick={() => {
                setDeleteModal(null);
                setDeleteConfirmText('');
                setDeleteError(null);
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={!canConfirmDelete || deleteBusy}
              onClick={() => void handleConfirmDelete()}
            >
              {deleteBusy
                ? 'Processing...'
                : deleteModal?.mode === 'permanent'
                  ? 'Delete Permanently'
                  : 'Move to Bin'}
            </Button>
          </div>
        </div>
      </Dialog>

      <CreateFestModal
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={(newFest) => setFests((prev) => [newFest, ...prev])}
      />

      <EditFestModal
        fest={editingFest}
        onOpenChange={(open) => {
          if (!open) setEditingFest(null);
        }}
        onUpdated={(updatedFest) =>
          setFests((prev) =>
            prev.map((item) => (item.id === updatedFest.id ? updatedFest : item))
          )
        }
      />
    </div>
  );
}
