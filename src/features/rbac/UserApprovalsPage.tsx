import axios from 'axios';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  DollarSign,
  MessageSquareWarning,
  Search,
  ShieldCheck,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button } from '../../components/ui/button.tsx';
import { Dialog } from '../../components/ui/dialog.tsx';
import { Input, Label, Textarea } from '../../components/ui/input.tsx';
import { formatCurrencyCents, formatDateShort, formatDateTime } from '../../lib/utils.ts';
import { apiClient } from '../auth/api-client.ts';
import { FestRecord } from '../fests/types.ts';
import { ApplicantUserRecord } from '../portal/types.ts';

type SectionTab = 'FEES' | 'APPLICANTS';
type ApprovalFilter = 'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED';
type TypeFilter = 'ALL' | 'PARTICIPANT' | 'VOLUNTEER' | 'JUDGE';
type FeesFilter = 'ACTION_NEEDED' | 'REVISION_REQUESTED' | 'FEES_APPROVED' | 'ALL';

export function UserApprovalsPage() {
  const [sectionTab, setSectionTab] = useState<SectionTab>('FEES');

  // Applicant approval state
  const [applicants, setApplicants] = useState<ApplicantUserRecord[]>([]);
  const [loadingApplicants, setLoadingApplicants] = useState(true);
  const [statusFilter, setStatusFilter] = useState<ApprovalFilter>('PENDING');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<ApplicantUserRecord | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');

  // Fees & Budget review state
  const [fests, setFests] = useState<FestRecord[]>([]);
  const [loadingFests, setLoadingFests] = useState(true);
  const [feesFilter, setFeesFilter] = useState<FeesFilter>('ACTION_NEEDED');
  const [feesSearchQuery, setFeesSearchQuery] = useState('');
  const [reviewFest, setReviewFest] = useState<FestRecord | null>(null);
  const [budgetUsdInput, setBudgetUsdInput] = useState('');
  const [feesNoteInput, setFeesNoteInput] = useState('');
  const [feesModalError, setFeesModalError] = useState<string | null>(null);
  const [feesBusyId, setFeesBusyId] = useState<string | null>(null);

  const [banner, setBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAllData = useCallback(async () => {
    setLoadingApplicants(true);
    setLoadingFests(true);
    setError(null);
    try {
      const [usersRes, festsRes] = await Promise.all([
        apiClient.get<{ users: ApplicantUserRecord[] }>('/rbac/users'),
        apiClient.get<{ fests: FestRecord[] }>('/fests'),
      ]);
      setApplicants(usersRes.data.users);
      setFests(festsRes.data.fests);
    } catch {
      setError('Unable to load Fees & User Approval queues.');
    } finally {
      setLoadingApplicants(false);
      setLoadingFests(false);
    }
  }, []);

  useEffect(() => {
    void loadAllData();
  }, [loadAllData]);

  const handleApplicantDecision = async (
    userId: string,
    decision: 'APPROVED' | 'REJECTED',
    reason?: string
  ) => {
    setBusyId(userId);
    setBanner(null);
    setError(null);
    try {
      await apiClient.post(`/rbac/users/${userId}/decision`, {
        decision,
        rejectionReason: reason,
      });
      setBanner(
        decision === 'APPROVED'
          ? 'Account approved. The user can now sign in and access the festival portal.'
          : 'Application declined and active tokens revoked.'
      );
      setRejectTarget(null);
      setRejectionReason('');
      await loadAllData();
    } catch {
      setError('Failed to record approval decision.');
    } finally {
      setBusyId(null);
    }
  };

  const openFeesReviewModal = (fest: FestRecord) => {
    setReviewFest(fest);
    setBudgetUsdInput(String(Math.round(fest.allocatedBudgetCents / 100)));
    setFeesNoteInput(fest.feesFeedback || '');
    setFeesModalError(null);
  };

  const handleFeesSubmit = async (
    fest: FestRecord,
    nextBudgetUsd?: string,
    notes?: string
  ) => {
    const parsedUsd = Number(nextBudgetUsd ?? Math.round(fest.allocatedBudgetCents / 100));
    if (!Number.isFinite(parsedUsd) || parsedUsd < 0) {
      setFeesModalError('Enter a valid non-negative USD budget amount.');
      return;
    }

    setFeesBusyId(fest.id);
    setBanner(null);
    setError(null);
    setFeesModalError(null);
    try {
      const res = await apiClient.post<{ fest: FestRecord }>(`/fests/${fest.id}/fees-review`, {
        allocatedBudgetCents: Math.round(parsedUsd * 100),
        feedback: notes?.trim() || undefined,
      });
      setFests((prev) => prev.map((item) => (item.id === fest.id ? res.data.fest : item)));
      setBanner(
        `Fees review approved (${formatCurrencyCents(res.data.fest.allocatedBudgetCents)}) for "${res.data.fest.name}". It is now unlocked for final Admin budget approval.`
      );
      setReviewFest(null);
    } catch (err) {
      const msg = axios.isAxiosError<{ error?: string }>(err)
        ? err.response?.data?.error || 'Failed to save fees budget approval.'
        : 'Failed to save fees budget approval.';
      if (reviewFest) {
        setFeesModalError(msg);
      } else {
        setError(msg);
      }
    } finally {
      setFeesBusyId(null);
    }
  };

  const applicantCounts = useMemo(
    () => ({
      pending: applicants.filter((a) => a.approvalStatus === 'PENDING').length,
      approved: applicants.filter((a) => a.approvalStatus === 'APPROVED').length,
      rejected: applicants.filter((a) => a.approvalStatus === 'REJECTED').length,
    }),
    [applicants]
  );

  const feesCounts = useMemo(
    () => ({
      pendingReview: fests.filter((f) => f.feesStageStatus === 'PENDING_FEES_REVIEW').length,
      revisionRequested: fests.filter(
        (f) => f.feesStageStatus === 'REVISION_REQUESTED' || f.budgetStatus === 'REVISION_REQUIRED'
      ).length,
      verified: fests.filter((f) => f.feesStageStatus === 'FEES_APPROVED').length,
    }),
    [fests]
  );

  const filteredApplicants = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return applicants.filter((item) => {
      const matchesStatus = statusFilter === 'ALL' || item.approvalStatus === statusFilter;
      const matchesType = typeFilter === 'ALL' || item.userType === typeFilter;
      const matchesQuery =
        !q ||
        item.fullName.toLowerCase().includes(q) ||
        item.email.toLowerCase().includes(q) ||
        item.organization.toLowerCase().includes(q) ||
        (item.volunteerTrack || '').toLowerCase().includes(q);
      return matchesStatus && matchesType && matchesQuery;
    });
  }, [applicants, statusFilter, typeFilter, searchQuery]);

  const filteredFests = useMemo(() => {
    const q = feesSearchQuery.trim().toLowerCase();
    return fests.filter((fest) => {
      const isRevision =
        fest.feesStageStatus === 'REVISION_REQUESTED' ||
        fest.budgetStatus === 'REVISION_REQUIRED';
      const matchesFilter =
        feesFilter === 'ALL'
          ? true
          : feesFilter === 'ACTION_NEEDED'
            ? fest.feesStageStatus !== 'FEES_APPROVED' || isRevision
            : feesFilter === 'REVISION_REQUESTED'
              ? isRevision
              : fest.feesStageStatus === 'FEES_APPROVED';

      const matchesQuery =
        !q ||
        fest.name.toLowerCase().includes(q) ||
        fest.city.toLowerCase().includes(q) ||
        (fest.budgetFeedback || '').toLowerCase().includes(q);
      return matchesFilter && matchesQuery;
    });
  }, [fests, feesFilter, feesSearchQuery]);

  const feesActionCount = feesCounts.pendingReview + feesCounts.revisionRequested;

  return (
    <div className="space-y-8">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 lg:flex-row lg:items-end">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Fees & User Approval
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Verify or adjust estimated festival budgets (Stage 1 before Admin sign-off) and approve
            participant, volunteer, and judge portal access.
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 self-start">
          <button
            type="button"
            onClick={() => setSectionTab('FEES')}
            className={`inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              sectionTab === 'FEES'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <DollarSign className="h-3.5 w-3.5" />
            Fees & Budget Review ({feesActionCount})
          </button>
          <button
            type="button"
            onClick={() => setSectionTab('APPLICANTS')}
            className={`inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              sectionTab === 'APPLICANTS'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <UserCheck className="h-3.5 w-3.5" />
            User Approvals ({applicantCounts.pending})
          </button>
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

      {sectionTab === 'FEES' ? (
        <div className="space-y-6">
          {/* Fees KPI Strip */}
          <div className="grid grid-cols-1 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            <div className="px-6 py-4">
              <p className="text-xs font-medium text-slate-600">Awaiting Initial Fees Review</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                {feesCounts.pendingReview}
              </p>
            </div>
            <div className="px-6 py-4">
              <p className="text-xs font-medium text-amber-700">Revisions Requested by Admin</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                {feesCounts.revisionRequested}
              </p>
            </div>
            <div className="px-6 py-4">
              <p className="text-xs font-medium text-emerald-700">Fees Verified for Admin Sign-Off</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                {feesCounts.verified}
              </p>
            </div>
          </div>

          {/* Fees Filter Toolbar */}
          <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
              {(
                [
                  ['ACTION_NEEDED', `Action Needed (${feesActionCount})`],
                  ['REVISION_REQUESTED', `Revisions (${feesCounts.revisionRequested})`],
                  ['FEES_APPROVED', `Verified (${feesCounts.verified})`],
                  ['ALL', 'All Festivals'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFeesFilter(key)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    feesFilter === key
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="relative w-full lg:max-w-xs">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input
                value={feesSearchQuery}
                onChange={(e) => setFeesSearchQuery(e.target.value)}
                placeholder="Search festival, city, or feedback..."
                className="pl-9"
              />
            </div>
          </div>

          {/* Fees & Budget Queue List */}
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            {loadingFests ? (
              <div className="space-y-3 p-6">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-20 animate-pulse rounded bg-slate-100" />
                ))}
              </div>
            ) : filteredFests.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
                <DollarSign className="h-8 w-8 text-slate-300" />
                <h3 className="mt-3 text-sm font-semibold text-slate-900">
                  No festival budgets in this queue
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  Switch filters or check back when organizers submit new estimated festival budgets.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredFests.map((fest, idx) => {
                  const isRevision =
                    fest.feesStageStatus === 'REVISION_REQUESTED' ||
                    fest.budgetStatus === 'REVISION_REQUIRED';

                  return (
                    <motion.div
                      key={fest.id}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.2, delay: idx * 0.03 }}
                      className="flex flex-col justify-between gap-5 p-6 transition-colors hover:bg-slate-50/70 lg:flex-row lg:items-center"
                    >
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="text-base font-semibold text-slate-900">
                            {fest.name}
                          </span>
                          <span className="text-slate-300">·</span>
                          <span className="text-slate-600">
                            {fest.city} ({formatDateShort(fest.startDate)})
                          </span>
                          <span className="text-slate-300">·</span>
                          {isRevision ? (
                            <span className="inline-flex items-center gap-1 font-medium text-amber-700">
                              <AlertTriangle className="h-3.5 w-3.5" />
                              Admin Revision Requested
                            </span>
                          ) : fest.feesStageStatus === 'FEES_APPROVED' ? (
                            <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                              <ShieldCheck className="h-3.5 w-3.5" />
                              Fees Verified
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                              <Clock className="h-3.5 w-3.5" />
                              Awaiting Fees Review
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-xs text-slate-600">
                          <span>
                            Estimated Budget:{' '}
                            <strong className="font-mono text-slate-900 tabular-nums">
                              {formatCurrencyCents(
                                fest.estimatedBudgetCents > 0
                                  ? fest.estimatedBudgetCents
                                  : fest.allocatedBudgetCents
                              )}
                            </strong>
                          </span>
                          <span>
                            Current Budget:{' '}
                            <strong className="font-mono text-slate-900 tabular-nums">
                              {formatCurrencyCents(fest.allocatedBudgetCents)}
                            </strong>
                          </span>
                          <span>
                            Admin Stage:{' '}
                            <strong className="font-medium text-slate-800">
                              {fest.budgetStatus.replace('_', ' ')}
                            </strong>
                          </span>
                        </div>

                        {fest.budgetFeedback && (
                          <div className="mt-2 flex items-start gap-2.5 rounded-md border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 text-xs text-amber-950">
                            <MessageSquareWarning className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                            <div>
                              <span className="font-semibold">Admin Revision Feedback:</span>{' '}
                              {fest.budgetFeedback}
                            </div>
                          </div>
                        )}

                        {fest.feesFeedback && (
                          <p className="text-xs text-slate-600">
                            <span className="font-medium text-slate-800">Fees Review Note:</span>{' '}
                            {fest.feesFeedback}
                          </p>
                        )}
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        {fest.feesStageStatus !== 'FEES_APPROVED' && (
                          <Button
                            size="sm"
                            disabled={feesBusyId === fest.id}
                            onClick={() =>
                              void handleFeesSubmit(
                                fest,
                                String(Math.round(fest.allocatedBudgetCents / 100)),
                                fest.feesFeedback || undefined
                              )
                            }
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Approve Estimated Budget
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant={fest.feesStageStatus === 'FEES_APPROVED' ? 'outline' : 'secondary'}
                          disabled={feesBusyId === fest.id}
                          onClick={() => openFeesReviewModal(fest)}
                        >
                          <DollarSign className="h-3.5 w-3.5" />
                          {isRevision
                            ? 'Revise Budget & Resubmit'
                            : fest.feesStageStatus === 'FEES_APPROVED'
                              ? 'Change Budget'
                              : 'Adjust Budget & Approve'}
                        </Button>
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Applicant KPI Strip */}
          <div className="grid grid-cols-1 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            <div className="px-6 py-4">
              <p className="text-xs font-medium text-amber-700">Awaiting Review</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                {applicantCounts.pending}
              </p>
            </div>
            <div className="px-6 py-4">
              <p className="text-xs font-medium text-emerald-700">Approved Members</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                {applicantCounts.approved}
              </p>
            </div>
            <div className="px-6 py-4">
              <p className="text-xs font-medium text-slate-500">Declined Applications</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                {applicantCounts.rejected}
              </p>
            </div>
          </div>

          {/* Filter Toolbar */}
          <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                {(['PENDING', 'APPROVED', 'REJECTED', 'ALL'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setStatusFilter(tab)}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      statusFilter === tab
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab === 'PENDING'
                      ? `Pending (${applicantCounts.pending})`
                      : tab === 'APPROVED'
                        ? `Approved (${applicantCounts.approved})`
                        : tab === 'REJECTED'
                          ? `Declined (${applicantCounts.rejected})`
                          : 'All Applicants'}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                {(['ALL', 'PARTICIPANT', 'VOLUNTEER', 'JUDGE'] as const).map((roleTab) => (
                  <button
                    key={roleTab}
                    type="button"
                    onClick={() => setTypeFilter(roleTab)}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      typeFilter === roleTab
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {roleTab === 'ALL'
                      ? 'All Types'
                      : roleTab === 'PARTICIPANT'
                        ? 'Participants'
                        : roleTab === 'VOLUNTEER'
                          ? 'Volunteers'
                          : 'Judges'}
                  </button>
                ))}
              </div>
            </div>

            <div className="relative w-full lg:max-w-xs">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search name, email, track..."
                className="pl-9"
              />
            </div>
          </div>

          {/* Applicants List */}
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            {loadingApplicants ? (
              <div className="space-y-3 p-6">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-16 animate-pulse rounded bg-slate-100" />
                ))}
              </div>
            ) : filteredApplicants.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
                <UserCheck className="h-8 w-8 text-slate-300" />
                <h3 className="mt-3 text-sm font-semibold text-slate-900">
                  No applications in this view
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  Switch filters above or wait for new participant and volunteer signups.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredApplicants.map((applicant, idx) => (
                  <motion.div
                    key={applicant.id}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.2, delay: idx * 0.03 }}
                    className="flex flex-col justify-between gap-4 p-6 transition-colors hover:bg-slate-50/70 lg:flex-row lg:items-center"
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="text-base font-semibold text-slate-900">
                          {applicant.fullName}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span className="font-mono font-medium text-slate-700">
                          {applicant.userType}
                        </span>
                        {applicant.volunteerTrack && (
                          <>
                            <span className="text-slate-300">/</span>
                            <span className="text-slate-600">{applicant.volunteerTrack}</span>
                          </>
                        )}
                        <span className="text-slate-300">·</span>
                        {applicant.approvalStatus === 'APPROVED' ? (
                          <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Approved
                          </span>
                        ) : applicant.approvalStatus === 'REJECTED' ? (
                          <span className="inline-flex items-center gap-1 font-medium text-red-700">
                            <XCircle className="h-3.5 w-3.5" />
                            Declined
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-medium text-amber-700">
                            <Clock className="h-3.5 w-3.5" />
                            Pending Review
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-slate-500">
                        {applicant.email} · {applicant.organization}
                        {applicant.phone ? ` · ${applicant.phone}` : ''}
                        <span className="mx-1.5 text-slate-300">·</span>
                        <span className="font-mono tabular-nums">
                          Applied {formatDateTime(applicant.createdAt)}
                        </span>
                      </p>

                      {applicant.motivation && (
                        <p className="max-w-3xl text-xs leading-relaxed text-slate-700">
                          “{applicant.motivation}”
                        </p>
                      )}

                      {applicant.approvalStatus === 'REJECTED' && applicant.rejectionReason && (
                        <p className="text-xs text-red-700">
                          Decline note: {applicant.rejectionReason}
                        </p>
                      )}

                      {applicant.reviewerName && applicant.reviewedAt && (
                        <p className="text-[11px] text-slate-400">
                          Reviewed by {applicant.reviewerName} on{' '}
                          {formatDateTime(applicant.reviewedAt)}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {applicant.approvalStatus !== 'APPROVED' && (
                        <Button
                          size="sm"
                          disabled={busyId === applicant.id}
                          onClick={() => void handleApplicantDecision(applicant.id, 'APPROVED')}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Approve Access
                        </Button>
                      )}

                      {applicant.approvalStatus !== 'REJECTED' && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busyId === applicant.id}
                          onClick={() => {
                            setRejectTarget(applicant);
                            setRejectionReason('');
                          }}
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Decline
                        </Button>
                      )}
                    </div>
                  </motion.div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Fees Budget Review & Adjustment Modal */}
      <Dialog
        open={Boolean(reviewFest)}
        onOpenChange={(open) => {
          if (!open) {
            setReviewFest(null);
            setFeesModalError(null);
          }
        }}
        title="Review & Adjust Festival Budget"
        description={
          reviewFest
            ? `Verify or modify the estimated budget for "${reviewFest.name}" before advancing it to final Admin approval.`
            : undefined
        }
      >
        <div className="space-y-4">
          {feesModalError && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
              {feesModalError}
            </div>
          )}

          {reviewFest?.budgetFeedback && (
            <div className="rounded-md border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
              <p className="font-semibold">Admin Revision Feedback:</p>
              <p className="mt-1 leading-relaxed">{reviewFest.budgetFeedback}</p>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="fees-budget-usd">Approved / Revised Budget (USD)</Label>
            <Input
              id="fees-budget-usd"
              type="number"
              min={0}
              value={budgetUsdInput}
              onChange={(e) => setBudgetUsdInput(e.target.value)}
            />
            {reviewFest && (
              <p className="text-[11px] text-slate-500">
                Original organizer estimate:{' '}
                {formatCurrencyCents(
                  reviewFest.estimatedBudgetCents > 0
                    ? reviewFest.estimatedBudgetCents
                    : reviewFest.allocatedBudgetCents
                )}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="fees-review-notes">Fees & User Approval Notes (Optional)</Label>
            <Textarea
              id="fees-review-notes"
              placeholder="e.g. Adjusted lighting line item per vendor quote; contingency capped at 8%."
              value={feesNoteInput}
              onChange={(e) => setFeesNoteInput(e.target.value)}
            />
          </div>

          <div className="flex justify-end gap-3 border-t border-slate-100 pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setReviewFest(null);
                setFeesModalError(null);
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={!reviewFest || feesBusyId === reviewFest.id}
              onClick={() => {
                if (reviewFest) {
                  void handleFeesSubmit(reviewFest, budgetUsdInput, feesNoteInput);
                }
              }}
            >
              {feesBusyId === reviewFest?.id
                ? 'Saving...'
                : 'Approve Fees & Forward to Admin'}
            </Button>
          </div>
        </div>
      </Dialog>

      {/* Decline Applicant Modal */}
      <Dialog
        open={Boolean(rejectTarget)}
        onOpenChange={(open) => {
          if (!open) setRejectTarget(null);
        }}
        title="Decline Portal Application"
        description={
          rejectTarget
            ? `Provide an optional note explaining why ${rejectTarget.fullName} cannot be approved.`
            : undefined
        }
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="reject-reason">Reason for Decline</Label>
            <Textarea
              id="reject-reason"
              placeholder="e.g. Unverified collective credentials or capacity reached for this track."
              value={rejectionReason}
              onChange={(e) => setRejectionReason(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-3 border-t border-slate-100 pt-4">
            <Button variant="outline" onClick={() => setRejectTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={!rejectTarget || busyId === rejectTarget.id}
              onClick={() => {
                if (rejectTarget) {
                  void handleApplicantDecision(rejectTarget.id, 'REJECTED', rejectionReason);
                }
              }}
            >
              Confirm Decline
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
