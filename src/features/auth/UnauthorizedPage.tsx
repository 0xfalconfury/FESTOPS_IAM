import { ArrowLeft, ShieldAlert } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../components/ui/button.tsx';
import { useAuthStore } from './auth.store.ts';

interface UnauthorizedPageProps {
  requiredPermissions?: string[];
}

export function UnauthorizedPage({ requiredPermissions = [] }: UnauthorizedPageProps) {
  const navigate = useNavigate();
  const admin = useAuthStore((s) => s.admin);

  return (
    <div className="mx-auto flex max-w-2xl flex-col items-start justify-center py-16">
      <div className="w-full rounded-lg border border-slate-200 bg-white p-8">
        <div className="flex items-center gap-3 text-red-700">
          <ShieldAlert className="h-6 w-6 shrink-0" />
          <span className="font-mono text-xs font-semibold tracking-wide uppercase">
            HTTP 403 · Access Restricted
          </span>
        </div>

        <h1 className="mt-4 text-2xl font-bold text-slate-900">
          Insufficient Permissions for This Module
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          Your current administrator identity does not hold the required authorization claims to
          view or modify this section. All route and API access is enforced against your PostgreSQL
          role bindings.
        </p>

        {requiredPermissions.length > 0 && (
          <div className="mt-6 border-t border-slate-100 pt-5">
            <p className="text-xs font-medium text-slate-500">Required Permission Claims</p>
            <div className="mt-2 flex flex-wrap gap-2 font-mono text-xs text-slate-800">
              {requiredPermissions.map((perm) => (
                <code
                  key={perm}
                  className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1"
                >
                  {perm}
                </code>
              ))}
            </div>
          </div>
        )}

        {admin && (
          <div className="mt-5 border-t border-slate-100 pt-5 text-xs text-slate-600">
            <span>Signed in as </span>
            <span className="font-medium text-slate-900">{admin.fullName}</span>
            <span className="mx-1.5 text-slate-300">·</span>
            <span>Roles: {admin.roles.join(', ') || 'None'}</span>
          </div>
        )}

        <div className="mt-8 flex items-center gap-3">
          <Button onClick={() => navigate('/fests')}>
            <ArrowLeft className="h-4 w-4" />
            Return to Festival Directory
          </Button>
          <Button variant="outline" onClick={() => navigate('/sessions')}>
            Review Active Session
          </Button>
        </div>
      </div>
    </div>
  );
}
