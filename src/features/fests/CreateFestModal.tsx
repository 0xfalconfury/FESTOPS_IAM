import { zodResolver } from '@hookform/resolvers/zod';
import axios from 'axios';
import { Loader2 } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '../../components/ui/button.tsx';
import { Dialog } from '../../components/ui/dialog.tsx';
import { Input, Label, Textarea } from '../../components/ui/input.tsx';
import { apiClient } from '../auth/api-client.ts';
import { FestRecord } from './types.ts';

const createFestFormSchema = z
  .object({
    name: z.string().min(3, 'Enter at least 3 characters.').max(180),
    category: z.string().min(2, 'Category is required.'),
    venue: z.string().min(2, 'Venue is required.'),
    city: z.string().min(2, 'City is required.'),
    startDate: z.string().min(1, 'Start date is required.'),
    endDate: z.string().min(1, 'End date is required.'),
    expectedAttendance: z.coerce.number().int().min(10, 'Minimum 10 expected attendees.'),
    budgetUsd: z.coerce.number().min(0, 'Budget must be 0 or greater.'),
    description: z.string().min(10, 'Provide a brief operational overview (min 10 chars).'),
  })
  .refine((v) => new Date(v.endDate) >= new Date(v.startDate), {
    message: 'End date must be on or after start date.',
    path: ['endDate'],
  });

type CreateFestFormValues = z.input<typeof createFestFormSchema>;

interface CreateFestModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (fest: FestRecord) => void;
}

export function CreateFestModal({ open, onOpenChange, onCreated }: CreateFestModalProps) {
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CreateFestFormValues>({
    resolver: zodResolver(createFestFormSchema),
    defaultValues: {
      name: '',
      category: 'Music & Arts',
      venue: '',
      city: '',
      startDate: '2027-05-15',
      endDate: '2027-05-17',
      expectedAttendance: 5000,
      budgetUsd: 250000,
      description: '',
    },
  });

  const onSubmit = async (rawValues: CreateFestFormValues) => {
    setServerError(null);
    const values = createFestFormSchema.parse(rawValues);
    try {
      const response = await apiClient.post<{ fest: FestRecord }>('/fests', {
        name: values.name,
        category: values.category,
        venue: values.venue,
        city: values.city,
        startDate: new Date(values.startDate).toISOString(),
        endDate: new Date(values.endDate).toISOString(),
        expectedAttendance: values.expectedAttendance,
        allocatedBudgetCents: Math.round(values.budgetUsd * 100),
        description: values.description,
      });
      onCreated(response.data.fest);
      reset();
      onOpenChange(false);
    } catch (err) {
      if (axios.isAxiosError<{ error?: string }>(err)) {
        setServerError(err.response?.data?.error || 'Failed to create festival.');
      } else {
        setServerError('Unexpected error creating festival.');
      }
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Provision New Festival"
      description="Create a festival record linked to your administrator identity in PostgreSQL."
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
            <Label htmlFor="fest-name">Festival Title</Label>
            <Input
              id="fest-name"
              placeholder="e.g. Meridian Electronic Arts Summit"
              {...register('name')}
            />
            {errors.name && <p className="text-xs text-red-600">{errors.name.message}</p>}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="fest-category">Category</Label>
            <select
              id="fest-category"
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
            <Label htmlFor="fest-city">Host City</Label>
            <Input id="fest-city" placeholder="Singapore" {...register('city')} />
            {errors.city && <p className="text-xs text-red-600">{errors.city.message}</p>}
          </div>

          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="fest-venue">Primary Venue</Label>
            <Input id="fest-venue" placeholder="Esplanade Waterfront Lawn" {...register('venue')} />
            {errors.venue && <p className="text-xs text-red-600">{errors.venue.message}</p>}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="fest-start">Start Date</Label>
            <Input id="fest-start" type="date" {...register('startDate')} />
            {errors.startDate && <p className="text-xs text-red-600">{errors.startDate.message}</p>}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="fest-end">End Date</Label>
            <Input id="fest-end" type="date" {...register('endDate')} />
            {errors.endDate && <p className="text-xs text-red-600">{errors.endDate.message}</p>}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="fest-attendance">Expected Attendance</Label>
            <Input id="fest-attendance" type="number" {...register('expectedAttendance')} />
            {errors.expectedAttendance && (
              <p className="text-xs text-red-600">{errors.expectedAttendance.message}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="fest-budget">Estimated Budget (USD)</Label>
            <Input id="fest-budget" type="number" {...register('budgetUsd')} />
            {errors.budgetUsd && <p className="text-xs text-red-600">{errors.budgetUsd.message}</p>}
          </div>

          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="fest-desc">Operational Scope</Label>
            <Textarea
              id="fest-desc"
              placeholder="Outline stage count, production schedule, and safety requirements..."
              {...register('description')}
            />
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
                Saving...
              </>
            ) : (
              'Create Festival'
            )}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
