import { zodResolver } from '@hookform/resolvers/zod';
import axios from 'axios';
import { signInWithPopup } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { Button } from '../../components/ui/button.tsx';
import { Input, Label, Textarea } from '../../components/ui/input.tsx';
import { auth, googleAuthProvider } from '../../lib/firebase.ts';
import { portalClient } from '../portal/portal-client.ts';
import { usePortalAuthStore } from '../portal/portal.store.ts';
import { PortalAuthResponse, PortalUser } from '../portal/types.ts';
import { apiClient } from './api-client.ts';
import { useAuthStore } from './auth.store.ts';
import { AuthApiError, AuthResponse } from './types.ts';

const loginSchema = z.object({
  email: z.string().email('Enter a valid email address.'),
  password: z.string().min(6, 'Password must be at least 6 characters.'),
});

const registerSchema = z.object({
  fullName: z.string().min(2, 'Full name is required.'),
  email: z.string().email('Enter a valid email address.'),
  organization: z.string().min(2, 'Enter your school, studio, or collective.'),
  phone: z.string().optional(),
  userType: z.enum(['PARTICIPANT', 'VOLUNTEER', 'JUDGE']),
  volunteerTrack: z.string().optional(),
  motivation: z.string().min(10, 'Tell us briefly how you plan to participate (min 10 chars).'),
  password: z.string().min(8, 'Password must be at least 8 characters.'),
});

type LoginFormValues = z.infer<typeof loginSchema>;
type RegisterFormValues = z.infer<typeof registerSchema>;

type PortalRealm = 'USER' | 'ADMIN';
type UserAuthMode = 'LOGIN' | 'REGISTER';

interface GateState {
  status: 'PENDING' | 'REJECTED';
  message: string;
  rejectionReason?: string | null;
  user?: PortalUser;
  lastEmail?: string;
  lastPassword?: string;
}

const ADMIN_DEMO_ACCOUNTS = [
  {
    label: 'Elena Vance',
    role: 'SUPER_ADMIN',
    email: 'superadmin@festops.io',
    note: 'Full IAM, RBAC & Approvals',
  },
  {
    label: 'Marcus Chen',
    role: 'FEST_MANAGER',
    email: 'manager@festops.io',
    note: 'Fests & User Approvals',
  },
  {
    label: 'Priya Nair',
    role: 'MODERATOR',
    email: 'moderator@festops.io',
    note: 'Read-only directory',
  },
  {
    label: 'Julian Mercer',
    role: 'Deactivated',
    email: 'suspended@festops.io',
    note: 'Tests 403 inactive lock',
  },
];

const USER_DEMO_ACCOUNTS = [
  {
    label: 'Maya Lin',
    tag: 'APPROVED · Participant',
    email: 'participant.approved@festops.io',
    note: 'Enters Festival Portal directly',
  },
  {
    label: 'Devon Brooks',
    tag: 'APPROVED · Volunteer',
    email: 'volunteer.approved@festops.io',
    note: 'Audio/Visual Crew & Shift Roster',
  },
  {
    label: 'Dr. Aris Thorne',
    tag: 'APPROVED · Judge',
    email: 'judge.approved@festops.io',
    note: 'Spatial & Design Jury Chair',
  },
  {
    label: 'Elena Rostova',
    tag: 'PENDING · Judge',
    email: 'judge.pending@festops.io',
    note: 'Blocked until Admin approves',
  },
];

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const setAdminSession = useAuthStore((s) => s.setSession);
  const setPortalSession = usePortalAuthStore((s) => s.setPortalSession);

  const [realm, setRealm] = useState<PortalRealm>('USER');
  const [userMode, setUserMode] = useState<UserAuthMode>('LOGIN');
  const [showPassword, setShowPassword] = useState(false);
  const [ssoLoading, setSsoLoading] = useState(false);
  const [checkingGate, setCheckingGate] = useState(false);
  const [imgError, setImgError] = useState(false);
  const [authError, setAuthError] = useState<{ code?: string; message: string } | null>(null);
  const [approvalGate, setApprovalGate] = useState<GateState | null>(null);

  const fromPath = (location.state as { from?: string } | null)?.from;

  const loginForm = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  const registerForm = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      fullName: '',
      email: '',
      organization: '',
      phone: '',
      userType: 'PARTICIPANT',
      volunteerTrack: 'Stage Logistics',
      motivation: '',
      password: '',
    },
  });

  const selectedRegUserType = registerForm.watch('userType');

  const switchRealm = (nextRealm: PortalRealm) => {
    setRealm(nextRealm);
    setAuthError(null);
    setApprovalGate(null);
  };

  const handleLoginSubmit = async (values: LoginFormValues) => {
    setAuthError(null);
    setApprovalGate(null);

    if (realm === 'ADMIN') {
      try {
        const res = await apiClient.post<AuthResponse>('/auth/login', values);
        setAdminSession(res.data.accessToken, res.data.admin);
        navigate(fromPath && !fromPath.startsWith('/portal') ? fromPath : '/fests', {
          replace: true,
        });
      } catch (err) {
        if (axios.isAxiosError<AuthApiError>(err)) {
          setAuthError({
            code: err.response?.data?.code,
            message: err.response?.data?.error || 'Unable to verify credentials.',
          });
        } else {
          setAuthError({ message: 'Unexpected authentication error.' });
        }
      }
      return;
    }

    // Participant / Volunteer Sign-In
    try {
      const res = await portalClient.post<PortalAuthResponse>('/login', values);
      setPortalSession(res.data.accessToken, res.data.user);
      navigate('/portal', { replace: true });
    } catch (err) {
      if (
        axios.isAxiosError<{
          code?: string;
          error: string;
          rejectionReason?: string | null;
          user?: PortalUser;
        }>(err)
      ) {
        const payload = err.response?.data;
        if (payload?.code === 'APPROVAL_PENDING' || payload?.code === 'APPROVAL_REJECTED') {
          setApprovalGate({
            status: payload.code === 'APPROVAL_REJECTED' ? 'REJECTED' : 'PENDING',
            message: payload.error,
            rejectionReason: payload.rejectionReason,
            user: payload.user,
            lastEmail: values.email,
            lastPassword: values.password,
          });
          return;
        }
        setAuthError({
          code: payload?.code,
          message: payload?.error || 'Invalid email or password.',
        });
      } else {
        setAuthError({ message: 'Unexpected sign-in error.' });
      }
    }
  };

  const handleRegisterSubmit = async (values: RegisterFormValues) => {
    setAuthError(null);
    try {
      const res = await portalClient.post<{
        code: string;
        message: string;
        user: PortalUser;
      }>('/register', values);

      setApprovalGate({
        status: 'PENDING',
        message: res.data.message,
        user: res.data.user,
        lastEmail: values.email,
        lastPassword: values.password,
      });
      registerForm.reset();
    } catch (err) {
      if (axios.isAxiosError<{ code?: string; error?: string }>(err)) {
        setAuthError({
          code: err.response?.data?.code,
          message: err.response?.data?.error || 'Unable to submit registration.',
        });
      } else {
        setAuthError({ message: 'Unexpected registration error.' });
      }
    }
  };

  const handleRecheckApproval = async () => {
    if (!approvalGate?.lastEmail || !approvalGate?.lastPassword) return;
    setCheckingGate(true);
    try {
      const res = await portalClient.post<PortalAuthResponse>('/login', {
        email: approvalGate.lastEmail,
        password: approvalGate.lastPassword,
      });
      setPortalSession(res.data.accessToken, res.data.user);
      navigate('/portal', { replace: true });
    } catch (err) {
      if (
        axios.isAxiosError<{
          code?: string;
          error: string;
          rejectionReason?: string | null;
          user?: PortalUser;
        }>(err)
      ) {
        const payload = err.response?.data;
        if (payload?.code === 'APPROVAL_PENDING' || payload?.code === 'APPROVAL_REJECTED') {
          setApprovalGate((prev) =>
            prev
              ? {
                  ...prev,
                  status: payload.code === 'APPROVAL_REJECTED' ? 'REJECTED' : 'PENDING',
                  message: payload.error,
                  rejectionReason: payload.rejectionReason,
                  user: payload.user,
                }
              : null
          );
        }
      }
    } finally {
      setCheckingGate(false);
    }
  };

  const handleGoogleSso = async () => {
    setAuthError(null);
    setSsoLoading(true);
    try {
      const credential = await signInWithPopup(auth, googleAuthProvider);
      const idToken = await credential.user.getIdToken();

      if (realm === 'ADMIN') {
        const res = await apiClient.post<AuthResponse>('/auth/firebase-sso', { idToken });
        setAdminSession(res.data.accessToken, res.data.admin);
        navigate('/fests', { replace: true });
      } else {
        const res = await portalClient.post<PortalAuthResponse>('/firebase-sso', {
          idToken,
          userType: userMode === 'REGISTER' ? selectedRegUserType : 'PARTICIPANT',
        });
        setPortalSession(res.data.accessToken, res.data.user);
        navigate('/portal', { replace: true });
      }
    } catch (err) {
      if (
        axios.isAxiosError<{
          code?: string;
          error: string;
          rejectionReason?: string | null;
          user?: PortalUser;
        }>(err)
      ) {
        const payload = err.response?.data;
        if (payload?.code === 'APPROVAL_PENDING' || payload?.code === 'APPROVAL_REJECTED') {
          setApprovalGate({
            status: payload.code === 'APPROVAL_REJECTED' ? 'REJECTED' : 'PENDING',
            message: payload.error,
            rejectionReason: payload.rejectionReason,
            user: payload.user,
          });
          return;
        }
        setAuthError({
          code: payload?.code,
          message: payload?.error || 'Google SSO sign-in failed.',
        });
      } else {
        setAuthError({ message: 'Google sign-in popup was cancelled or blocked.' });
      }
    } finally {
      setSsoLoading(false);
    }
  };

  const fillDemo = (email: string) => {
    setAuthError(null);
    setApprovalGate(null);
    setUserMode('LOGIN');
    loginForm.setValue('email', email, { shouldValidate: true });
    loginForm.setValue('password', 'FestOps!2026', { shouldValidate: true });
  };

  const heroImage =
    realm === 'USER'
      ? '/src/assets/images/portal_festival_horizon_1795331742166.jpg'
      : '/src/assets/images/login_fest_pavilion_1794932970992.jpg';

  return (
    <div className="grid min-h-screen w-full bg-white lg:grid-cols-12">
      {/* Left Immersive Showcase Panel */}
      <div className="relative hidden overflow-hidden bg-slate-950 lg:col-span-5 lg:flex lg:flex-col lg:justify-between">
        <AnimatePresence mode="wait">
          <motion.div
            key={realm}
            initial={{ opacity: 0, scale: 1.03 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
            className="absolute inset-0"
          >
            {!imgError ? (
              <img
                src={heroImage}
                alt="Architectural festival venue illuminated at dusk"
                referrerPolicy="no-referrer"
                onError={() => setImgError(true)}
                className="h-full w-full object-cover opacity-80"
              />
            ) : (
              <div className="h-full w-full bg-gradient-to-br from-slate-900 via-slate-950 to-amber-950/40" />
            )}
          </motion.div>
        </AnimatePresence>

        <div
          className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/50 to-slate-950/35"
          aria-hidden="true"
        />

        <div className="relative z-10 p-10">
          <span className="font-display text-xl font-bold tracking-tight text-white">
            FestOps
          </span>
        </div>

        <AnimatePresence mode="wait">
          <motion.div
            key={`${realm}-copy`}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
            className="relative z-10 p-10"
          >
            <h2 className="max-w-md text-3xl font-bold tracking-tight text-white">
              {realm === 'USER'
                ? 'Curated festivals, stage crews, and verified passes.'
                : 'Unified festival operations and identity governance.'}
            </h2>
            <p className="mt-3 max-w-md text-sm leading-relaxed text-slate-300">
              {realm === 'USER'
                ? 'Apply as a Festival Participant, Stage Volunteer, or Competition Judge. Every applicant is verified by an operations administrator before entering the portal.'
                : 'Role-based access control, applicant approval workflows, budget sign-off, and rotating session security backed by PostgreSQL.'}
            </p>
            <div className="mt-8 flex items-center gap-4 border-t border-white/15 pt-5 text-xs text-slate-300">
              {realm === 'USER' ? (
                <>
                  <span>Admin-Approved Access</span>
                  <span aria-hidden="true">·</span>
                  <span>Participants & Volunteers</span>
                  <span aria-hidden="true">·</span>
                  <span>Jury Panels</span>
                </>
              ) : (
                <>
                  <span>HttpOnly Refresh Rotation</span>
                  <span aria-hidden="true">·</span>
                  <span>Granular RBAC Claims</span>
                  <span aria-hidden="true">·</span>
                  <span>Approval Governance</span>
                </>
              )}
            </div>
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Right Authentication & Registration Column */}
      <div className="flex flex-col justify-center px-6 py-10 sm:px-12 lg:col-span-7 lg:px-16">
        <div className="mx-auto w-full max-w-md">
          {/* Realm Switcher: Participant/Volunteer vs Admin IAM */}
          <div className="mb-8 grid grid-cols-2 gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => switchRealm('USER')}
              className={`flex items-center justify-center gap-2 rounded-md px-3 py-2 text-xs font-semibold whitespace-nowrap transition-all duration-150 cursor-pointer ${
                realm === 'USER'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              User & Judge Portal
            </button>
            <button
              type="button"
              onClick={() => switchRealm('ADMIN')}
              className={`flex items-center justify-center gap-2 rounded-md px-3 py-2 text-xs font-semibold whitespace-nowrap transition-all duration-150 cursor-pointer ${
                realm === 'ADMIN'
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              Administrator IAM
            </button>
          </div>

          <AnimatePresence mode="wait">
            {approvalGate ? (
              /* Pending or Rejected Admin Approval Gate Screen */
              <motion.div
                key="approval-gate"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
                className="rounded-lg border border-slate-200 bg-white p-7"
              >
                <div
                  className={`flex items-center gap-2.5 text-xs font-semibold uppercase tracking-wide ${
                    approvalGate.status === 'REJECTED' ? 'text-red-700' : 'text-amber-700'
                  }`}
                >
                  {approvalGate.status === 'REJECTED' ? (
                    <XCircle className="h-5 w-5" />
                  ) : (
                    <Clock className="h-5 w-5" />
                  )}
                  <span>
                    {approvalGate.status === 'REJECTED'
                      ? 'Application Declined'
                      : 'Administrator Approval Required'}
                  </span>
                </div>

                <h1 className="mt-3 text-xl font-bold text-slate-900">
                  {approvalGate.status === 'REJECTED'
                    ? 'Portal access was not granted'
                    : 'Your account is awaiting review'}
                </h1>

                <p className="mt-2 text-sm leading-relaxed text-slate-600">
                  {approvalGate.message}
                </p>

                {approvalGate.user && (
                  <div className="mt-5 space-y-2 border-t border-slate-100 pt-4 text-xs text-slate-600">
                    <div className="flex justify-between">
                      <span className="text-slate-400">Applicant</span>
                      <span className="font-medium text-slate-900">
                        {approvalGate.user.fullName}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Track</span>
                      <span className="font-mono text-slate-800">
                        {approvalGate.user.userType}
                        {approvalGate.user.volunteerTrack
                          ? ` · ${approvalGate.user.volunteerTrack}`
                          : ''}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Organization</span>
                      <span className="text-slate-800">{approvalGate.user.organization}</span>
                    </div>
                  </div>
                )}

                {approvalGate.rejectionReason && (
                  <div className="mt-4 rounded border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                    <span className="font-semibold">Reviewer note:</span>{' '}
                    {approvalGate.rejectionReason}
                  </div>
                )}

                <div className="mt-6 flex flex-wrap gap-3">
                  {approvalGate.lastEmail && approvalGate.lastPassword && (
                    <Button
                      onClick={handleRecheckApproval}
                      disabled={checkingGate}
                      className="flex-1"
                    >
                      <RefreshCw className={`h-4 w-4 ${checkingGate ? 'animate-spin' : ''}`} />
                      {checkingGate ? 'Checking...' : 'Check Approval Status'}
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    onClick={() => {
                      setApprovalGate(null);
                      setUserMode('LOGIN');
                    }}
                  >
                    <ArrowLeft className="h-4 w-4" />
                    Back to Sign In
                  </Button>
                </div>
              </motion.div>
            ) : (
              <motion.div
                key={`${realm}-${userMode}`}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              >
                <div className="mb-6 flex items-end justify-between gap-4">
                  <div>
                    <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                      {realm === 'ADMIN'
                        ? 'Administrator Sign In'
                        : userMode === 'REGISTER'
                          ? 'Apply for Festival Access'
                          : 'Participant, Volunteer & Judge Sign In'}
                    </h1>
                    <p className="mt-1 text-sm text-slate-500">
                      {realm === 'ADMIN'
                        ? 'Authenticate to manage fests, budgets, RBAC, and applicant approvals.'
                        : userMode === 'REGISTER'
                          ? 'Register as a participant, volunteer, or judge. An admin will review and unlock access.'
                          : 'Approved participants, volunteers, and judges can enter the festival portal.'}
                    </p>
                  </div>
                </div>

                {/* Participant / Volunteer Sub-Mode Tabs */}
                {realm === 'USER' && (
                  <div className="mb-6 flex border-b border-slate-200 text-sm font-medium">
                    <button
                      type="button"
                      onClick={() => {
                        setUserMode('LOGIN');
                        setAuthError(null);
                      }}
                      className={`pb-2.5 pr-5 transition-colors cursor-pointer ${
                        userMode === 'LOGIN'
                          ? 'border-b-2 border-slate-900 text-slate-900'
                          : 'text-slate-500 hover:text-slate-900'
                      }`}
                    >
                      Sign In
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setUserMode('REGISTER');
                        setAuthError(null);
                      }}
                      className={`pb-2.5 px-5 transition-colors cursor-pointer ${
                        userMode === 'REGISTER'
                          ? 'border-b-2 border-slate-900 text-slate-900'
                          : 'text-slate-500 hover:text-slate-900'
                      }`}
                    >
                      Apply / Register
                    </button>
                  </div>
                )}

                {authError && (
                  <div
                    role="alert"
                    className="mb-5 flex items-start gap-3 rounded-md border border-red-200 bg-red-50 p-3.5 text-sm text-red-800"
                  >
                    <div className="mt-0.5 text-red-600">
                      {authError.code === 'ACCOUNT_INACTIVE' ? (
                        <Ban className="h-4 w-4 shrink-0" />
                      ) : authError.code === 'ACCOUNT_LOCKED' ? (
                        <Lock className="h-4 w-4 shrink-0" />
                      ) : (
                        <AlertTriangle className="h-4 w-4 shrink-0" />
                      )}
                    </div>
                    <div>
                      <p className="font-medium">
                        {authError.code === 'ACCOUNT_INACTIVE'
                          ? 'Account Deactivated'
                          : authError.code === 'ACCOUNT_LOCKED'
                            ? 'Account Temporarily Locked'
                            : 'Request Rejected'}
                      </p>
                      <p className="mt-0.5 text-xs leading-relaxed text-red-700">
                        {authError.message}
                      </p>
                    </div>
                  </div>
                )}

                {realm === 'USER' && userMode === 'REGISTER' ? (
                  /* Registration Form for Participants & Volunteers */
                  <form
                    onSubmit={registerForm.handleSubmit(handleRegisterSubmit)}
                    className="space-y-4"
                    noValidate
                  >
                    <div className="space-y-1.5">
                      <Label>Joining As</Label>
                      <div className="grid grid-cols-3 gap-2">
                        {(['PARTICIPANT', 'VOLUNTEER', 'JUDGE'] as const).map((kind) => {
                          const active = selectedRegUserType === kind;
                          return (
                            <button
                              key={kind}
                              type="button"
                              onClick={() => {
                                registerForm.setValue('userType', kind);
                                if (kind === 'VOLUNTEER') {
                                  registerForm.setValue('volunteerTrack', 'Stage Logistics');
                                } else if (kind === 'JUDGE') {
                                  registerForm.setValue(
                                    'volunteerTrack',
                                    'Sound & Electronic Arts'
                                  );
                                }
                              }}
                              className={`rounded-md border px-2.5 py-2.5 text-left text-xs transition-colors cursor-pointer ${
                                active
                                  ? 'border-slate-900 bg-slate-900 text-white'
                                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              <p className="font-semibold">
                                {kind === 'PARTICIPANT'
                                  ? 'Participant'
                                  : kind === 'VOLUNTEER'
                                    ? 'Volunteer'
                                    : 'Judge'}
                              </p>
                              <p
                                className={`mt-0.5 text-[11px] leading-snug ${
                                  active ? 'text-slate-300' : 'text-slate-500'
                                }`}
                              >
                                {kind === 'PARTICIPANT'
                                  ? 'Delegate passes'
                                  : kind === 'VOLUNTEER'
                                    ? 'Stage & A/V crew'
                                    : 'Jury & scoring'}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label htmlFor="reg-name">Full Name</Label>
                        <Input
                          id="reg-name"
                          placeholder="Sora Takahashi"
                          {...registerForm.register('fullName')}
                        />
                        {registerForm.formState.errors.fullName && (
                          <p className="text-xs text-red-600">
                            {registerForm.formState.errors.fullName.message}
                          </p>
                        )}
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="reg-org">Organization / School</Label>
                        <Input
                          id="reg-org"
                          placeholder="Kyoto Design Studio"
                          {...registerForm.register('organization')}
                        />
                        {registerForm.formState.errors.organization && (
                          <p className="text-xs text-red-600">
                            {registerForm.formState.errors.organization.message}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label htmlFor="reg-email">Email</Label>
                        <Input
                          id="reg-email"
                          type="email"
                          placeholder="you@domain.com"
                          {...registerForm.register('email')}
                        />
                        {registerForm.formState.errors.email && (
                          <p className="text-xs text-red-600">
                            {registerForm.formState.errors.email.message}
                          </p>
                        )}
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="reg-phone">Phone (Optional)</Label>
                        <Input
                          id="reg-phone"
                          placeholder="+65 9123 4567"
                          {...registerForm.register('phone')}
                        />
                      </div>
                    </div>

                    {selectedRegUserType === 'VOLUNTEER' && (
                      <div className="space-y-1.5">
                        <Label htmlFor="reg-track">Preferred Volunteer Track</Label>
                        <select
                          id="reg-track"
                          {...registerForm.register('volunteerTrack')}
                          className="flex h-10 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
                        >
                          <option value="Stage Logistics">Stage Logistics</option>
                          <option value="Audio/Visual Crew">Audio/Visual Crew</option>
                          <option value="Guest Concierge">Guest Concierge</option>
                          <option value="Safety & Crowd Operations">
                            Safety & Crowd Operations
                          </option>
                        </select>
                      </div>
                    )}

                    {selectedRegUserType === 'JUDGE' && (
                      <div className="space-y-1.5">
                        <Label htmlFor="reg-judge-panel">Judging Panel & Discipline</Label>
                        <select
                          id="reg-judge-panel"
                          {...registerForm.register('volunteerTrack')}
                          className="flex h-10 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
                        >
                          <option value="Sound & Electronic Arts">Sound & Electronic Arts</option>
                          <option value="Spatial & Industrial Design">
                            Spatial & Industrial Design
                          </option>
                          <option value="Live Performance & Visuals">
                            Live Performance & Visuals
                          </option>
                          <option value="Craft & Cultural Innovation">
                            Craft & Cultural Innovation
                          </option>
                        </select>
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <Label htmlFor="reg-motivation">
                        {selectedRegUserType === 'JUDGE'
                          ? 'Judging Credentials & Experience'
                          : 'Participation Note'}
                      </Label>
                      <Textarea
                        id="reg-motivation"
                        placeholder={
                          selectedRegUserType === 'JUDGE'
                            ? 'Outline prior jury panels, curation background, or adjudication experience...'
                            : 'Briefly describe your exhibition, attendance goals, or crew experience...'
                        }
                        className="min-h-[72px]"
                        {...registerForm.register('motivation')}
                      />
                      {registerForm.formState.errors.motivation && (
                        <p className="text-xs text-red-600">
                          {registerForm.formState.errors.motivation.message}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="reg-password">Create Password</Label>
                      <Input
                        id="reg-password"
                        type="password"
                        placeholder="Minimum 8 characters"
                        {...registerForm.register('password')}
                      />
                      {registerForm.formState.errors.password && (
                        <p className="text-xs text-red-600">
                          {registerForm.formState.errors.password.message}
                        </p>
                      )}
                    </div>

                    <Button
                      type="submit"
                      className="w-full"
                      disabled={registerForm.formState.isSubmitting}
                    >
                      {registerForm.formState.isSubmitting ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Submitting Application...
                        </>
                      ) : (
                        <>
                          <UserPlus className="h-4 w-4" />
                          Submit for Admin Approval
                        </>
                      )}
                    </Button>
                  </form>
                ) : (
                  /* Sign-In Form (Shared for Admin IAM & Participant/Volunteer) */
                  <>
                    <form
                      onSubmit={loginForm.handleSubmit(handleLoginSubmit)}
                      className="space-y-4"
                      noValidate
                    >
                      <div className="space-y-1.5">
                        <Label htmlFor="email">
                          {realm === 'ADMIN' ? 'Administrator Email' : 'Registered Email'}
                        </Label>
                        <Input
                          id="email"
                          type="email"
                          autoComplete="email"
                          placeholder={
                            realm === 'ADMIN' ? 'name@festops.io' : 'participant@festops.io'
                          }
                          {...loginForm.register('email')}
                        />
                        {loginForm.formState.errors.email && (
                          <p className="text-xs text-red-600">
                            {loginForm.formState.errors.email.message}
                          </p>
                        )}
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="password">Password</Label>
                        <div className="relative">
                          <Input
                            id="password"
                            type={showPassword ? 'text' : 'password'}
                            autoComplete="current-password"
                            placeholder="Enter your password"
                            className="pr-10"
                            {...loginForm.register('password')}
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((prev) => !prev)}
                            className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-700 cursor-pointer"
                            aria-label={showPassword ? 'Hide password' : 'Show password'}
                          >
                            {showPassword ? (
                              <EyeOff className="h-4 w-4" />
                            ) : (
                              <Eye className="h-4 w-4" />
                            )}
                          </button>
                        </div>
                        {loginForm.formState.errors.password && (
                          <p className="text-xs text-red-600">
                            {loginForm.formState.errors.password.message}
                          </p>
                        )}
                      </div>

                      <Button
                        type="submit"
                        className="w-full"
                        disabled={loginForm.formState.isSubmitting || ssoLoading}
                      >
                        {loginForm.formState.isSubmitting ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" />
                            Verifying...
                          </>
                        ) : (
                          <>
                            <KeyRound className="h-4 w-4" />
                            {realm === 'ADMIN' ? 'Sign In to Admin Console' : 'Enter Festival Portal'}
                          </>
                        )}
                      </Button>
                    </form>

                    <div className="relative my-5">
                      <div className="absolute inset-0 flex items-center">
                        <span className="w-full border-t border-slate-200" />
                      </div>
                      <div className="relative flex justify-center text-xs">
                        <span className="bg-white px-3 text-slate-400">Or continue with</span>
                      </div>
                    </div>

                    <Button
                      type="button"
                      variant="outline"
                      className="w-full"
                      onClick={handleGoogleSso}
                      disabled={loginForm.formState.isSubmitting || ssoLoading}
                    >
                      {ssoLoading ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Connecting to Google...
                        </>
                      ) : (
                        <>
                          <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                            <path
                              d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                              fill="#4285F4"
                            />
                            <path
                              d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                              fill="#34A853"
                            />
                            <path
                              d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                              fill="#FBBC05"
                            />
                            <path
                              d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                              fill="#EA4335"
                            />
                          </svg>
                          Continue with Google
                        </>
                      )}
                    </Button>

                    {/* Quick-Fill Sample Accounts */}
                    <div className="mt-7 border-t border-slate-200 pt-5">
                      <p className="text-xs font-semibold text-slate-700">
                        {realm === 'ADMIN'
                          ? 'Seeded Admin IAM Accounts'
                          : 'Sample Participant, Volunteer & Judge Accounts'}
                      </p>
                      <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {realm === 'ADMIN'
                          ? ADMIN_DEMO_ACCOUNTS.map((acct) => (
                              <button
                                key={acct.email}
                                type="button"
                                onClick={() => fillDemo(acct.email)}
                                className="flex flex-col items-start rounded-md border border-slate-200 bg-slate-50/70 px-3 py-2 text-left transition-colors hover:border-slate-300 hover:bg-slate-100 cursor-pointer"
                              >
                                <div className="flex w-full items-center justify-between gap-2">
                                  <span className="text-xs font-semibold text-slate-900">
                                    {acct.label}
                                  </span>
                                  <span className="font-mono text-[10px] text-slate-600">
                                    {acct.role}
                                  </span>
                                </div>
                                <span className="mt-0.5 text-[11px] text-slate-500">
                                  {acct.note}
                                </span>
                              </button>
                            ))
                          : USER_DEMO_ACCOUNTS.map((acct) => (
                              <button
                                key={acct.email}
                                type="button"
                                onClick={() => fillDemo(acct.email)}
                                className="flex flex-col items-start rounded-md border border-slate-200 bg-slate-50/70 px-3 py-2 text-left transition-colors hover:border-slate-300 hover:bg-slate-100 cursor-pointer"
                              >
                                <span className="text-xs font-semibold text-slate-900">
                                  {acct.label}
                                </span>
                                <span className="mt-0.5 font-mono text-[10px] text-slate-600">
                                  {acct.tag}
                                </span>
                                <span className="mt-0.5 text-[11px] text-slate-500">
                                  {acct.note}
                                </span>
                              </button>
                            ))}
                      </div>
                    </div>
                  </>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
