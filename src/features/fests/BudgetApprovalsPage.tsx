import axios from 'axios';
import { AlertTriangle, CheckCircle2, Clock, ShieldCheck, XCircle } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Button } from '../../components/ui/button.tsx';
import { Dialog } from '../../components/ui/dialog.tsx';
import { Label, Textarea } from '../../components/ui/input.tsx';
import { formatCurrencyCents, formatDateShort } from '../../lib/utils.ts';
import { apiClient } from '../auth/api-client.ts';
import { FestRecord } from './types.ts';

interface FeedbackModalState {
  fest: FestRecord;
  decision: 'REVISION_REQUIRED' | 'REJECTED';
}

function FeesStageCell({ fest }: { fest: FestRecord }) {
  if (fest.feesStageStatus === 'FEES_APPROVED') {
    return (
      <div className="space-y-0.5">
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
          <ShieldCheck className="h-3.5 w-3.5" />
          Fees Verified
        </span>
        {fest.feesReviewerName && (
          <p className="text-[11px] text-slate-500">By {fest.feesReviewerName}</p>
        )}
        {fest.feesFeedback && (
          <p className="max-w-[220px] text-[11px] text-slate-500" title={fest.feesFeedback}>
            Note: {fest.feesFeedback}
          </p>
        )}
      </div>
    );
  }

  if (fest.feesStageStatus === 'REVISION_REQUESTED') {
    return (
      <div className="space-y-0.5">
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700">
          <AlertTriangle className="h-3.5 w-3.5" />
          In Fees Revision
        </span>
        <p className="text-[11px] text-slate-500">Sent to Fees & User Approval</p>
      </div>
    );
  }

  return (
    <div className="space-y-0.5">
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
        <Clock className="h-3.5 w-3.5" />
        Awaiting Fees Review
      </span>
      <p className="text-[11px] text-slate-500">Stage 1 review required first</p>
    </div>
  );
}

export function BudgetApprovalsPage() {
  const [fests, setFests] = useState<FestRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [feedbackModal, setFeedbackModal] = useState<FeedbackModalState | null>(null);
  const [feedbackText, setFeedbackText] = useState('');
  const [modalError, setModalError] = useState<string | null>(null);

  const loadFests = useCallback(async () => {
    setLoading(true);
    try {
      const response = await apiClient.get<{ fests: FestRecord[] }>('/fests');
      setFests(response.data.fests);
    } catch {
      setError('Unable to load budget approval queue.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFests();
  }, [loadFests]);

  const handleDecision = async (
    festId: string,
    decision: 'APPROVED' | 'REVISION_REQUIRED' | 'REJECTED' | 'PENDING',
    feedback?: string
  ) => {
    setBusyId(festId);
    setError(null);
    setBanner(null);
    setModalError(null);
    try {
      const res = await apiClient.post<{ fest: FestRecord }>(`/fests/${festId}/approve-budget`, {
        decision,
        feedback,
      });
      setFests((prev) => prev.map((item) => (item.id === festId ? res.data.fest : item)));
      setBanner(
        decision === 'APPROVED'
          ? `Approved final budget for "${res.data.fest.name}".`
          : decision === 'REJECTED'
            ? `Rejected budget for "${res.data.fest.name}" with reviewer feedback.`
            : `Sent revision feedback for "${res.data.fest.name}" to Fees & User Approval.`
      );
      setFeedbackModal(null);
      setFeedbackText('');
    } catch (err) {
      const msg = axios.isAxiosError<{ error?: string }>(err)
        ? err.response?.data?.error || 'Failed to record budget decision.'
        : 'Failed to record budget decision.';
      if (feedbackModal) {
        setModalError(msg);
      } else {
        setError(msg);
      }
    } finally {
      setBusyId(null);
    }
  };

  const openFeedbackDialog = (
    fest: FestRecord,
    decision: 'REVISION_REQUIRED' | 'REJECTED'
  ) => {
    setFeedbackModal({ fest, decision });
    setFeedbackText(fest.budgetFeedback || '');
    setModalError(null);
  };

  return (
    <div className="space-y-8">
      <div className="border-b border-slate-200 pb-6">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Budget Sign-Off & Governance
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Two-stage workflow enforced by <code className="font-mono text-xs text-slate-700">budget:approve</code>.
          Estimated budgets must first be verified or adjusted in <strong>Fees & User Approval</strong> before final admin sign-off.
        </p>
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

      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        {loading ? (
          <div className="space-y-3 p-6">
            {[1, 2, 3].map((idx) => (
              <div key={idx} className="h-14 animate-pulse rounded bg-slate-100" />
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-6 py-3">Festival Initiative</th>
                  <th className="px-6 py-3">Dates</th>
                  <th className="px-6 py-3 text-right">Budget</th>
                  <th className="px-6 py-3">Stage 1 · Fees Review</th>
                  <th className="px-6 py-3">Stage 2 · Admin Decision</th>
                  <th className="px-6 py-3 text-right">Sign-Off Controls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {fests.map((fest) => {
                  const feesReady = fest.feesStageStatus === 'FEES_APPROVED';
                  return (
                    <tr key={fest.id} className="hover:bg-slate-50/70">
                      <td className="px-6 py-4">
                        <p className="font-semibold text-slate-900">{fest.name}</p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {fest.city} · Submitted by {fest.creatorName}
                        </p>
                        {fest.budgetFeedback && (
                          <p className="mt-1.5 max-w-md text-xs leading-relaxed text-slate-600">
                            <span className="font-medium text-slate-800">Admin feedback:</span>{' '}
                            {fest.budgetFeedback}
                          </p>
                        )}
                      </td>
                      <td className="px-6 py-4 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        {formatDateShort(fest.startDate)}
                      </td>
                      <td className="px-6 py-4 text-right font-mono text-sm font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        <p>{formatCurrencyCents(fest.allocatedBudgetCents)}</p>
                        {fest.estimatedBudgetCents > 0 &&
                          fest.estimatedBudgetCents !== fest.allocatedBudgetCents && (
                            <p className="mt-0.5 text-[11px] font-normal text-slate-500">
                              Initial est. {formatCurrencyCents(fest.estimatedBudgetCents)}
                            </p>
                          )}
                      </td>
                      <td className="px-6 py-4">
                        <FeesStageCell fest={fest} />
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        {fest.budgetStatus === 'APPROVED' ? (
                          <div>
                            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Approved
                            </span>
                            {fest.approverName && (
                              <p className="mt-0.5 text-[11px] text-slate-500">
                                By {fest.approverName}
                              </p>
                            )}
                          </div>
                        ) : fest.budgetStatus === 'REJECTED' ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700">
                            <XCircle className="h-3.5 w-3.5" />
                            Rejected
                          </span>
                        ) : fest.budgetStatus === 'REVISION_REQUIRED' ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700">
                            <AlertTriangle className="h-3.5 w-3.5" />
                            Revision Required
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
                            <Clock className="h-3.5 w-3.5" />
                            {feesReady ? 'Ready for Admin Sign-Off' : 'Blocked on Fees'}
                          </span>
                        )}
                      </td>
                      <td className="px-6 py-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <Button
                            size="sm"
                            variant={fest.budgetStatus === 'APPROVED' ? 'secondary' : 'default'}
                            disabled={
                              busyId === fest.id ||
                              fest.budgetStatus === 'APPROVED' ||
                              !feesReady
                            }
                            title={
                              !feesReady
                                ? 'Fees & User Approval must approve or adjust this estimated budget first.'
                                : undefined
                            }
                            onClick={() => void handleDecision(fest.id, 'APPROVED')}
                          >
                            {!feesReady ? 'Awaiting Fees' : 'Approve'}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busyId === fest.id}
                            onClick={() => openFeedbackDialog(fest, 'REVISION_REQUIRED')}
                          >
                            Request Revision
                          </Button>
                          <Button
                            size="sm"
                            variant="destructive"
                            disabled={busyId === fest.id || fest.budgetStatus === 'REJECTED'}
                            onClick={() => openFeedbackDialog(fest, 'REJECTED')}
                          >
                            Reject
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Dialog
        open={Boolean(feedbackModal)}
        onOpenChange={(open) => {
          if (!open) {
            setFeedbackModal(null);
            setModalError(null);
          }
        }}
        title={
          feedbackModal?.decision === 'REJECTED'
            ? 'Reject Festival Budget'
            : 'Send Revision to Fees & User Approval'
        }
        description={
          feedbackModal
            ? feedbackModal.decision === 'REJECTED'
              ? `Explain why the ${formatCurrencyCents(feedbackModal.fest.allocatedBudgetCents)} budget proposal for "${feedbackModal.fest.name}" is being rejected.`
              : `Your feedback will appear in Fees & User Approval so the fees team can review or adjust the ${formatCurrencyCents(feedbackModal.fest.allocatedBudgetCents)} budget for "${feedbackModal.fest.name}" before resubmission.`
            : undefined
        }
      >
        <div className="space-y-4">
          {modalError && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
              {modalError}
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="budget-feedback-input">
              {feedbackModal?.decision === 'REJECTED'
                ? 'Rejection Reason & Feedback'
                : 'Revision Feedback (Visible in Fees & User Approval)'}
            </Label>
            <Textarea
              id="budget-feedback-input"
              placeholder={
                feedbackModal?.decision === 'REJECTED'
                  ? 'e.g. Allocation exceeds quarterly reserve cap and lacks sponsor commitments.'
                  : 'e.g. Itemize stage lighting rental vs. municipal permit fees and reduce contingency by 12%.'
              }
              value={feedbackText}
              onChange={(e) => setFeedbackText(e.target.value)}
            />
            <p className="text-[11px] text-slate-500">
              Minimum 5 characters. Stored on the festival record, surfaced in Fees & User Approval, and logged in audit logs.
            </p>
          </div>

          <div className="flex justify-end gap-3 border-t border-slate-100 pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setFeedbackModal(null);
                setModalError(null);
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant={feedbackModal?.decision === 'REJECTED' ? 'destructive' : 'default'}
              disabled={
                !feedbackModal ||
                busyId === feedbackModal.fest.id ||
                feedbackText.trim().length < 5
              }
              onClick={() => {
                if (feedbackModal) {
                  void handleDecision(
                    feedbackModal.fest.id,
                    feedbackModal.decision,
                    feedbackText.trim()
                  );
                }
              }}
            >
              {feedbackModal?.decision === 'REJECTED'
                ? 'Confirm Budget Rejection'
                : 'Send Revision & Feedback'}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
