export interface PortalUser {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  organization: string;
  userType: 'PARTICIPANT' | 'VOLUNTEER' | 'JUDGE';
  volunteerTrack: string | null;
  motivation: string | null;
  approvalStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
  lastLoginAt: string | null;
  createdAt: string;
}

export interface PortalAuthResponse {
  accessToken: string;
  user: PortalUser;
}

export interface PortalFestRegistration {
  id: string;
  roleType: 'PARTICIPANT' | 'VOLUNTEER' | 'JUDGE';
  shiftOrTier: string;
  status: string;
  createdAt: string;
}

export interface PortalFestItem {
  id: string;
  slug: string;
  name: string;
  category: string;
  venue: string;
  city: string;
  startDate: string;
  endDate: string;
  expectedAttendance: number;
  status: string;
  coverImageUrl: string | null;
  description: string;
  registeredCount: number;
  myRegistration: PortalFestRegistration | null;
}

export interface ApplicantUserRecord extends PortalUser {
  rejectionReason: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewerName: string | null;
  registrationCount: number;
}

export interface PortalShiftAssignment {
  id: string;
  status: 'ASSIGNED' | 'CHECKED_IN' | 'COMPLETED';
  checkedInAt: string | null;
  completedAt: string | null;
  minutesLogged: number;
  assignedAt: string;
}

export interface PortalShiftItem {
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
  status: 'OPEN' | 'CLOSED' | 'COMPLETED';
  instructions: string;
  myAssignment: PortalShiftAssignment | null;
}

