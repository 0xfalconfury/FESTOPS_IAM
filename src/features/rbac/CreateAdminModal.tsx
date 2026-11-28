import { zodResolver } from '@hookform/resolvers/zod';
import axios from 'axios';
import { Loader2 } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '../../components/ui/button.tsx';
import { Dialog } from '../../components/ui/dialog.tsx';
import { Input, Label } from '../../components/ui/input.tsx';
import { apiClient } from '../auth/api-client.ts';
import { RoleItem } from './types.ts';

const createAdminSchema = z.object({
  fullName: z.string().min(2, 'Full name is required.'),
  email: z.string().email('Enter a valid corporate email address.'),
  title: z.string().min(2, 'Job title is required.'),
  password: z.string().min(8, 'Initial password must be at least 8 characters.'),
  isMfaEnabled: z.boolean(),
});

type CreateAdminValues = z.infer<typeof createAdminSchema>;

interface CreateAdminModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  roles: RoleItem[];
  onProvisioned: () => void;
}

export function CreateAdminModal({
  open,
  onOpenChange,
  roles,
  onProvisioned,
}: CreateAdminModalProps) {
  const [selectedRoleIds, setSelectedRoleIds] = useState<string[]>([]);
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CreateAdminValues>({
    resolver: zodResolver(createAdminSchema),
    defaultValues: {
      fullName: '',
      email: '',
      title: 'Festival Coordinator',
      password: '',
      isMfaEnabled: true,
    },
  });

  const toggleRole = (roleId: string) => {
    setSelectedRoleIds((prev) =>
      prev.includes(roleId) ? prev.filter((id) => id !== roleId) : [...prev, roleId]
    );
  };

  const onSubmit = async (values: CreateAdminValues) => {
    setServerError(null);
    if (selectedRoleIds.length === 0) {
      setServerError('Select at least one RBAC role for this administrator.');
      return;
    }

    try {
      await apiClient.post('/rbac/admins', {
        ...values,
        roleIds: selectedRoleIds,
      });
      reset();
      setSelectedRoleIds([]);
      onProvisioned();
      onOpenChange(false);
    } catch (err) {
      if (axios.isAxiosError<{ error?: string }>(err)) {
        setServerError(err.response?.data?.error || 'Failed to provision administrator.');
      } else {
        setServerError('Unexpected provisioning error.');
      }
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Provision Administrator Identity"
      description="Create a new bcrypt-secured administrator account with explicit RBAC role bindings."
    >
      {serverError && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
          {serverError}
        </div>
      )}

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="adm-name">Full Name</Label>
          <Input id="adm-name" placeholder="Aria Lindqvist" {...register('fullName')} />
          {errors.fullName && <p className="text-xs text-red-600">{errors.fullName.message}</p>}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="adm-email">Corporate Email</Label>
            <Input
              id="adm-email"
              type="email"
              placeholder="aria@festops.io"
              {...register('email')}
            />
            {errors.email && <p className="text-xs text-red-600">{errors.email.message}</p>}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="adm-title">Operational Title</Label>
            <Input id="adm-title" {...register('title')} />
            {errors.title && <p className="text-xs text-red-600">{errors.title.message}</p>}
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="adm-pass">Initial Password</Label>
          <Input
            id="adm-pass"
            type="password"
            placeholder="Minimum 8 characters"
            {...register('password')}
          />
          {errors.password && <p className="text-xs text-red-600">{errors.password.message}</p>}
        </div>

        <div className="space-y-2">
          <Label>Assigned Roles (Multi-Role Supported)</Label>
          <div className="space-y-2 rounded-md border border-slate-200 bg-slate-50/70 p-3">
            {roles.map((role) => {
              const checked = selectedRoleIds.includes(role.id);
              return (
                <label
                  key={role.id}
                  className="flex cursor-pointer items-start gap-2.5 text-xs text-slate-800"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleRole(role.id)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                  />
                  <div>
                    <span className="font-mono font-semibold text-slate-900">{role.name}</span>
                    <p className="text-slate-500">{role.description}</p>
                  </div>
                </label>
              );
            })}
          </div>
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
          <input
            type="checkbox"
            {...register('isMfaEnabled')}
            className="h-4 w-4 rounded border-slate-300 text-slate-900"
          />
          Require Multi-Factor Authentication (MFA) flag on account
        </label>

        <div className="sticky bottom-0 -mx-6 -mb-5 mt-5 flex justify-end gap-3 border-t border-slate-100 bg-white/95 px-6 py-4 backdrop-blur-xs">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Provisioning...
              </>
            ) : (
              'Provision Account'
            )}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
