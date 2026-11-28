import { zodResolver } from '@hookform/resolvers/zod';
import axios from 'axios';
import { Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '../../components/ui/button.tsx';
import { Dialog } from '../../components/ui/dialog.tsx';
import { Input, Label, Textarea } from '../../components/ui/input.tsx';
import { apiClient } from '../auth/api-client.ts';
import { FestRecord } from './types.ts';

const editFestFormSchema = z
  .object({
    name: z.string().min(3, 'Enter at least 3 characters.').max(180),
    category: z.string().min(2, 'Category is required.'),
    venue: z.string().min(2, 'Venue is required.'),
    city: z.string().min(2, 'City is required.'),
    startDate: z.string().min(1, 'Start date is required.'),
    endDate: z.string().min(1, 'End date is required.'),
    status: z.enum(['DRAFT', 'PLANNING', 'ACTIVE', 'COMPLETED', 'ARCHIVED']),
    expectedAttendance: z.coerce.number().int().min(10, 'Minimum 10 expected attendees.'),
    budgetUsd: z.coerce.number().min(0, 'Budget must be 0 or greater.'),
    description: z.string().min(10, 'Provide a brief operational overview (min 10 chars).'),
  })
  .refine((v) => new Date(v.endDate) >= new Date(v.startDate), {
    message: 'End date must be on or after start date.',
    path: ['endDate'],
  });

type EditFestFormValues = z.input<typeof editFestFormSchema>;

interface EditFestModalProps {
  fest: FestRecord | null;
  onOpenChange: (open: boolean) => void;
  onUpdated: (fest: FestRecord) => void;
}

function toDateInputValue(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

export function EditFestModal({ fest, onOpenChange, onUpdated }: EditFestModalProps) {
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<EditFestFormValues>({
    resolver: zodResolver(editFestFormSchema),
    defaultValues: {
      name: '',
      category: 'Music & Arts',
      venue: '',
      city: '',
      startDate: '',
      endDate: '',
      status: 'PLANNING',
      expectedAttendance: 5000,
      budgetUsd: 250000,
      description: '',
    },
  });

  useEffect(() => {
    if (fest) {
      setServerError(null);
      reset({
        name: fest.name,
        category: fest.category,
        venue: fest.venue,
        city: fest.city,
        startDate: toDateInputValue(fest.startDate),
        endDate: toDateInputValue(fest.endDate),
        status: fest.status,
        expectedAttendance: fest.expectedAttendance,
        budgetUsd: Math.round(fest.allocatedBudgetCents / 100),
        description: fest.description,
      });
    }
  }, [fest, reset]);

  const onSubmit = async (rawValues: EditFestFormValues) => {
    if (!fest) return;
    setServerError(null);
    const values = editFestFormSchema.parse(rawValues);
    try {
      const response = await apiClient.patch<{ fest: FestRecord }>(`/fests/${fest.id}`, {
        name: values.name,
        category: values.category,
        venue: values.venue,
        city: values.city,
        startDate: new Date(values.startDate).toISOString(),
        endDate: new Date(values.endDate).toISOString(),
        status: values.status,
        expectedAttendance: values.expectedAttendance,
        allocatedBudgetCents: Math.round(values.budgetUsd * 100),
        description: values.description,
      });
      onUpdated(response.data.fest);
      onOpenChange(false);
    } catch (err) {
      if (axios.isAxiosError<{ error?: string }>(err)) {
        setServerError(err.response?.data?.error || 'Failed to update festival.');
      } else {
        setServerError('Unexpected error updating festival.');
      }
    }
  };

  return (
    <Dialog
      open={Boolean(fest)}
      onOpenChange={onOpenChange}
      title="Edit Festival Details"
      description={
        fest ? `Modify schedule, venue, capacity, or budget allocation for ${fest.name}.` : undefined
      }
      maxWidthClass="max-w-2xl"
    >
      {serverError && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
          {serverError}
        </div>
      )}

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="edit-fest-name">Festival Title</Label>
            <Input id="edit-fest-name" {...register('name')} />
            {errors.name && <p className="text-xs text-red-600">{errors.name.message}</p>}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="edit-fest-category">Category</Label>
            <select
              id="edit-fest-category"
              className="flex h-10 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
              {...register('category')}
            >
              <option value="Music & Arts">Music & Arts</option>
              <option value="Design & Tech">Design & Tech</option>
              <option value="Cultural Summit">Cultural Summit</option>
              <option value="Culinary & Craft">Culinary & Craft</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="edit-fest-status">Operational Status</Label>
            <select
              id="edit-fest-status"
              className="flex h-10 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
              {...register('status')}
            >
              <option value="DRAFT">Draft</option>
              <option value="PLANNING">Planning</option>
              <option value="ACTIVE">Active</option>
              <option value="COMPLETED">Completed</option>
              <option value="ARCHIVED">Archived</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="edit-fest-city">Host City</Label>
            <Input id="edit-fest-city" {...register('city')} />
            {errors.city && <p className="text-xs text-red-600">{errors.city.message}</p>}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="edit-fest-venue">Primary Venue</Label>
            <Input id="edit-fest-venue" {...register('venue')} />
            {errors.venue && <p className="text-xs text-red-600">{errors.venue.message}</p>}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="edit-fest-start">Start Date</Label>
            <Input id="edit-fest-start" type="date" {...register('startDate')} />
            {errors.startDate && (
              <p className="text-xs text-red-600">{errors.startDate.message}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="edit-fest-end">End Date</Label>
            <Input id="edit-fest-end" type="date" {...register('endDate')} />
            {errors.endDate && <p className="text-xs text-red-600">{errors.endDate.message}</p>}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="edit-fest-attendance">Expected Attendance</Label>
            <Input id="edit-fest-attendance" type="number" {...register('expectedAttendance')} />
            {errors.expectedAttendance && (
              <p className="text-xs text-red-600">{errors.expectedAttendance.message}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="edit-fest-budget">Requested Budget (USD)</Label>
            <Input id="edit-fest-budget" type="number" {...register('budgetUsd')} />
            {errors.budgetUsd && (
              <p className="text-xs text-red-600">{errors.budgetUsd.message}</p>
            )}
          </div>

          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="edit-fest-desc">Operational Scope</Label>
            <Textarea id="edit-fest-desc" {...register('description')} />
            {errors.description && (
              <p className="text-xs text-red-600">{errors.description.message}</p>
            )}
          </div>
        </div>

        <div className="sticky bottom-0 -mx-6 -mb-5 mt-5 flex justify-end gap-3 border-t border-slate-100 bg-white/95 px-6 py-4 backdrop-blur-xs">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Saving Changes...
              </>
            ) : (
              'Save Changes'
            )}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
