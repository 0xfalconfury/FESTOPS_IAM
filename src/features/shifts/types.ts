export type ShiftStatus = 'OPEN' | 'CLOSED' | 'COMPLETED';
export type ShiftAssignmentStatus = 'ASSIGNED' | 'CHECKED_IN' | 'COMPLETED';

export interface ShiftAssignmentRecord {
  id: string;
  shiftId: string;
  userId: string;
  volunteerName: string;
  volunteerEmail: string;
  volunteerOrg: string;
  volunteerTrack: string | null;
  status: ShiftAssignmentStatus;
  checkedInAt: string | null;
  completedAt: string | null;
  minutesLogged: number;
  notes: string | null;
  assignedAt: string;
}

export interface VolunteerShiftRecord {
  id: string;
  festId: string;
  festName: string;
  festCity: string;
  title: string;
  track: string;
  location: string;
  startTime: string;
  endTime: string;
  capacity: number;
  filledCount: number;
  status: ShiftStatus;
  instructions: string;
  createdAt: string;
  updatedAt: string;
  assignments: ShiftAssignmentRecord[];
}

export interface ShiftsSummaryMetrics {
  totalShifts: number;
  openSlots: number;
  totalAssignments: number;
  totalVerifiedMinutes: number;
}
