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
import { FestRecord } from '../fests/types.ts';
import { VolunteerShiftRecord } from './types.ts';

const CREW_TRACKS = [
  'Audio/Visual Crew',
  'Stage Logistics',
  'Guest Concierge',
  'Safety & Crowd Operations',
  'Artist Hospitality',
  'General Operations',
];

const createShiftFormSchema = z
  .object({
    festId: z.string().uuid('Select a festival.'),
    title: z.string().min(3, 'Enter a shift title (min 3 chars).').max(160),
    track: z.string().min(2, 'Select a crew track.').max(100),
    location: z.string().min(2, 'Enter the stage or check-in zone.').max(160),
    startTime: z.string().min(8, 'Start time is required.'),
    endTime: z.string().min(8, 'End time is required.'),
    capacity: z.coerce.number().int().min(1, 'Minimum 1 slot.').max(500, 'Max 500 slots.'),
    instructions: z.string().min(10, 'Add crew instructions (min 10 chars).').max(2000),
  })
  .refine((v) => new Date(v.endTime).getTime() > new Date(v.startTime).getTime(), {
    message: 'End time must be after start time.',
    path: ['endTime'],
  });

type CreateShiftFormValues = z.input<typeof createShiftFormSchema>;

interface CreateShiftModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fests: FestRecord[];
  onCreated: (shift: VolunteerShiftRecord) => void;
}

export function CreateShiftModal({
  open,
  onOpenChange,
  fests,
  onCreated,
}: CreateShiftModalProps) {
  const [serverError, setServerError] = useState<string | null>(null);

  const defaultFestId = fests[0]?.id ?? '';

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<CreateShiftFormValues>({
    resolver: zodResolver(createShiftFormSchema),
    defaultValues: {
      festId: defaultFestId,
      title: '',
      track: CREW_TRACKS[0],
      location: '',
      startTime: '2026-12-13T08:00',
      endTime: '2026-12-13T12:00',
      capacity: 8,
      instructions: '',
    },
  });

  useEffect(() => {
    if (defaultFestId) {
      setValue('festId', defaultFestId);
    }
  }, [defaultFestId, setValue]);

  const onSubmit = async (rawValues: CreateShiftFormValues) => {
    setServerError(null);
    const values = createShiftFormSchema.parse(rawValues);
    try {
      const response = await apiClient.post<{ shift: VolunteerShiftRecord }>('/shifts', {
        festId: values.festId,
        title: values.title,
        track: values.track,
        location: values.location,
        startTime: new Date(values.startTime).toISOString(),
        endTime: new Date(values.endTime).toISOString(),
        capacity: values.capacity,
        instructions: values.instructions,
      });
      onCreated(response.data.shift);
      reset({
        festId: defaultFestId,
        title: '',
        track: CREW_TRACKS[0],
        location: '',
        startTime: '2026-12-13T08:00',
        endTime: '2026-12-13T12:00',
        capacity: 8,
        instructions: '',
      });
      onOpenChange(false);
    } catch (err) {
      if (axios.isAxiosError<{ error?: string }>(err)) {
        setServerError(err.response?.data?.error || 'Failed to publish volunteer shift.');
      } else {
        setServerError('Unexpected error while publishing shift.');
      }
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Publish Volunteer Shift"
      description="Schedule a time-bound crew block with capacity limits for approved volunteers."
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
            <Label htmlFor="shift-fest">Festival</Label>
            <select
              id="shift-fest"
              className="flex h-10 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
              {...register('festId')}
            >
              {fests.length === 0 && <option value="">No festivals available</option>}
              {fests.map((fest) => (
                <option key={fest.id} value={fest.id}>
                  {fest.name} ({fest.city})
                </option>
              ))}
            </select>
            {errors.festId && <p className="text-xs text-red-600">{errors.festId.message}</p>}
          </div>

          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="shift-title">Shift Title</Label>
            <Input
              id="shift-title"
              placeholder="e.g. Main Stage Monitor Patch & Cable Run"
              {...register('title')}
            />
            {errors.title && <p className="text-xs text-red-600">{errors.title.message}</p>}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="shift-track">Crew Track</Label>
            <select
              id="shift-track"
              className="flex h-10 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
              {...register('track')}
            >
              {CREW_TRACKS.map((track) => (
                <option key={track} value={track}>
                  {track}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="shift-capacity">Volunteer Capacity</Label>
            <Input id="shift-capacity" type="number" min={1} max={500} {...register('capacity')} />
            {errors.capacity && <p className="text-xs text-red-600">{errors.capacity.message}</p>}
          </div>

          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="shift-location">Check-In Zone / Stage Location</Label>
            <Input
              id="shift-location"
              placeholder="e.g. Marina Waterfront · Backstage Gate B"
              {...register('location')}
            />
            {errors.location && <p className="text-xs text-red-600">{errors.location.message}</p>}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="shift-start">Start Date & Time</Label>
            <Input id="shift-start" type="datetime-local" {...register('startTime')} />
            {errors.startTime && <p className="text-xs text-red-600">{errors.startTime.message}</p>}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="shift-end">End Date & Time</Label>
            <Input id="shift-end" type="datetime-local" {...register('endTime')} />
            {errors.endTime && <p className="text-xs text-red-600">{errors.endTime.message}</p>}
          </div>

          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="shift-instructions">Crew Briefing & Gear Instructions</Label>
            <Textarea
              id="shift-instructions"
              placeholder="Check-in radio channel, safety gear, supervisor contact, and shift duties..."
              {...register('instructions')}
            />
            {errors.instructions && (
              <p className="text-xs text-red-600">{errors.instructions.message}</p>
            )}
          </div>
        </div>

        <div className="sticky bottom-0 -mx-6 -mb-5 mt-5 flex justify-end gap-3 border-t border-slate-100 bg-white/95 px-6 py-4 backdrop-blur-xs">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" disabled={isSubmitting || fests.length === 0}>
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Publishing...
              </>
            ) : (
              'Publish Shift'
            )}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
