import {
  Calendar,
  CheckCircle2,
  Clock,
  Compass,
  LogOut,
  MapPin,
  Search,
  Sparkles,
  Ticket,
  UserCheck,
  Users,
  Wrench,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../components/ui/button.tsx';
import { Input } from '../../components/ui/input.tsx';
import { formatDateShort, formatDateTime } from '../../lib/utils.ts';
import { portalClient } from './portal-client.ts';
import { usePortalAuthStore } from './portal.store.ts';
import { PortalFestItem, PortalShiftItem } from './types.ts';

const PARTICIPANT_TIERS = [
  'All-Access Delegate Pass',
  'General Admission Pass',
  'Workshop & Exhibition Pass',
];

const VOLUNTEER_SHIFTS = [
  'Audio/Visual Crew · Main Stage',
  'Stage Logistics · Load-In',
  'Guest Concierge · VIP Gate',
  'Safety & Crowd Operations',
];

const JUDGE_PANELS = [
  'Lead Jury Panel · Main Showcase',
  'Sound & Electronic Arts Jury',
  'Spatial & Industrial Design Jury',
  'Live Performance & Visuals Jury',
  'Craft & Cultural Innovation Jury',
];

function formatHours(minutes: number): string {
  const hrs = minutes / 60;
  return `${hrs % 1 === 0 ? hrs.toFixed(0) : hrs.toFixed(1)}h`;
}

function FestCover({ url, name }: { url: string | null; name: string }) {
  const [failed, setFailed] = useState(false);

  if (!url || failed) {
    return (
      <div className="flex h-48 w-full items-center justify-center bg-gradient-to-br from-slate-800 to-slate-900 text-slate-400">
        <Calendar className="h-7 w-7" />
      </div>
    );
  }

  return (
    <img
      src={url}
      alt={name}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="h-48 w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
    />
  );
}

export function PortalHomePage() {
  const navigate = useNavigate();
  const user = usePortalAuthStore((s) => s.user);
  const logoutPortal = usePortalAuthStore((s) => s.logoutPortal);

  const isVolunteer = user?.userType === 'VOLUNTEER';
  const isJudge = user?.userType === 'JUDGE';

  const [fests, setFests] = useState<PortalFestItem[]>([]);
  const [shifts, setShifts] = useState<PortalShiftItem[]>([]);
  const [totalMinutesLogged, setTotalMinutesLogged] = useState(0);
  const [loading, setLoading] = useState(true);
  const [activeView, setActiveView] = useState<'discover' | 'shifts' | 'schedule'>('discover');
  const [searchQuery, setSearchQuery] = useState('');
  const [trackFilter, setTrackFilter] = useState<string>('ALL');
  const [selectedChoice, setSelectedChoice] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [heroError, setHeroError] = useState(false);
  const [crewImgError, setCrewImgError] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadPortalData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const festsRes = await portalClient.get<{ fests: PortalFestItem[] }>('/fests');
      setFests(festsRes.data.fests);

      if (isVolunteer) {
        const shiftsRes = await portalClient.get<{
          shifts: PortalShiftItem[];
          totalMinutesLogged: number;
        }>('/shifts');
        setShifts(shiftsRes.data.shifts);
        setTotalMinutesLogged(shiftsRes.data.totalMinutesLogged);
      }
    } catch {
      setError('Unable to load scheduled festivals and shift roster.');
    } finally {
      setLoading(false);
    }
  }, [isVolunteer]);

  useEffect(() => {
    void loadPortalData();
  }, [loadPortalData]);

  const handleLogout = async () => {
    await logoutPortal();
    navigate('/login', { replace: true });
  };

  const defaultOption = isVolunteer
    ? user?.volunteerTrack
      ? `${user.volunteerTrack} · Main Stage`
      : VOLUNTEER_SHIFTS[0]
    : isJudge
      ? user?.volunteerTrack
        ? `${user.volunteerTrack} Jury`
        : JUDGE_PANELS[0]
      : PARTICIPANT_TIERS[0];

  const optionsList = isVolunteer
    ? VOLUNTEER_SHIFTS
    : isJudge
      ? JUDGE_PANELS
      : PARTICIPANT_TIERS;

  const handleConfirmRegistration = async (festId: string) => {
    const chosen = selectedChoice[festId] || defaultOption;
    setBusyId(festId);
    setFeedback(null);
    setError(null);
    try {
      await portalClient.post(`/fests/${festId}/register`, { shiftOrTier: chosen });
      setFeedback('Your festival credential has been confirmed and recorded.');
      await loadPortalData();
    } catch {
      setError('Unable to confirm registration.');
    } finally {
      setBusyId(null);
    }
  };

  const handleWithdraw = async (festId: string) => {
    setBusyId(festId);
    setFeedback(null);
    setError(null);
    try {
      await portalClient.delete(`/fests/${festId}/register`);
      setFeedback('Registration withdrawn.');
      await loadPortalData();
    } catch {
      setError('Unable to withdraw registration.');
    } finally {
      setBusyId(null);
    }
  };

  const handleClaimShift = async (shiftId: string, title: string) => {
    setBusyId(shiftId);
    setFeedback(null);
    setError(null);
    try {
      await portalClient.post(`/shifts/${shiftId}/claim`);
      setFeedback(`Shift claimed: "${title}".`);
      await loadPortalData();
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        'Unable to claim volunteer shift.';
      setError(msg);
    } finally {
      setBusyId(null);
    }
  };

  const handleReleaseShift = async (shiftId: string, title: string) => {
    setBusyId(shiftId);
    setFeedback(null);
    setError(null);
    try {
      await portalClient.delete(`/shifts/${shiftId}/claim`);
      setFeedback(`Shift released: "${title}".`);
      await loadPortalData();
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        'Unable to release volunteer shift.';
      setError(msg);
    } finally {
      setBusyId(null);
    }
  };

  const displayedFests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return fests.filter((f) => {
      const matchesTab = activeView === 'discover' || Boolean(f.myRegistration);
      const matchesSearch =
        !q ||
        f.name.toLowerCase().includes(q) ||
        f.city.toLowerCase().includes(q) ||
        f.category.toLowerCase().includes(q);
      return matchesTab && matchesSearch;
    });
  }, [fests, activeView, searchQuery]);

  const availableTracks = useMemo(() => {
    const tracks = Array.from(new Set(shifts.map((s) => s.track)));
    return ['ALL', ...tracks];
  }, [shifts]);

  const displayedShifts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return shifts.filter((s) => {
      const matchesTrack = trackFilter === 'ALL' || s.track === trackFilter;
      const matchesSearch =
        !q ||
        s.title.toLowerCase().includes(q) ||
        s.festName.toLowerCase().includes(q) ||
        s.location.toLowerCase().includes(q) ||
        s.track.toLowerCase().includes(q);
      return matchesTrack && matchesSearch;
    });
  }, [shifts, trackFilter, searchQuery]);

  const confirmedCount = useMemo(
    () => fests.filter((f) => Boolean(f.myRegistration)).length,
    [fests]
  );

  const claimedShiftCount = useMemo(
    () => shifts.filter((s) => Boolean(s.myAssignment)).length,
    [shifts]
  );

  if (!user) return null;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Three-Zone Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-8 px-6">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            FestOps
          </span>

          <nav className="flex items-center gap-6 text-sm font-medium">
            <button
              type="button"
              onClick={() => setActiveView('discover')}
              className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
                activeView === 'discover'
                  ? 'border-b-2 border-slate-900 text-slate-900'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              Explore Festivals
            </button>
            {isVolunteer && (
              <button
                type="button"
                onClick={() => setActiveView('shifts')}
                className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
                  activeView === 'shifts'
                    ? 'border-b-2 border-slate-900 text-slate-900'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                Shift Roster ({claimedShiftCount})
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveView('schedule')}
              className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
                activeView === 'schedule'
                  ? 'border-b-2 border-slate-900 text-slate-900'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              My Credentials ({confirmedCount})
            </button>
          </nav>

          <div className="flex items-center gap-4 shrink-0">
            <div className="hidden text-right sm:block">
              <p className="text-xs font-semibold text-slate-900">{user.fullName}</p>
              <p className="font-mono text-[11px] text-emerald-700">
                {user.userType} · APPROVED
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={handleLogout}>
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </Button>
          </div>
        </div>
      </header>

      {/* Immersive Panoramic Hero */}
      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
        className="relative overflow-hidden bg-slate-950"
      >
        {!heroError ? (
          <img
            src="/src/assets/images/portal_festival_horizon_1795331742166.jpg"
            alt="Festival grounds illuminated at twilight"
            referrerPolicy="no-referrer"
            onError={() => setHeroError(true)}
            className="absolute inset-0 h-full w-full object-cover opacity-75"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-slate-900 via-slate-950 to-amber-950/40" />
        )}
        <div
          className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/60 to-slate-950/35"
          aria-hidden="true"
        />

        <div className="relative z-10 mx-auto max-w-7xl px-6 py-16 sm:py-20">
          <div className="flex flex-col justify-between gap-8 lg:flex-row lg:items-end">
            <div className="max-w-2xl">
              <div className="flex items-center gap-2 text-xs font-medium text-amber-300">
                <CheckCircle2 className="h-4 w-4" />
                <span>
                  Verified{' '}
                  {isVolunteer
                    ? 'Volunteer Crew'
                    : isJudge
                      ? 'Competition Judge'
                      : 'Festival Participant'}
                </span>
                <span aria-hidden="true">·</span>
                <span>{user.organization}</span>
              </div>

              <h1 className="mt-3 text-3xl font-bold tracking-tight text-white sm:text-4xl">
                Welcome back, {user.fullName}.
              </h1>
              <p className="mt-3 text-base leading-relaxed text-slate-200">
                {isVolunteer
                  ? 'Your volunteer credentials are approved. Claim time-bound crew shifts, inspect stage briefings, and track your verified service hours.'
                  : isJudge
                    ? 'Your judge credentials are approved. Browse active international festivals, confirm jury panel seats, and manage your evaluation schedule.'
                    : 'Your participant access is approved. Browse active international festivals, reserve delegate passes, and manage your upcoming itinerary.'}
              </p>
            </div>

            <div
              className={`grid ${isVolunteer ? 'grid-cols-3' : 'grid-cols-2'} gap-6 border-t border-white/15 pt-5 text-white lg:border-t-0 lg:border-l lg:pt-0 lg:pl-8`}
            >
              <div>
                <p className="text-xs text-slate-300">Active Festivals</p>
                <p className="mt-1 font-mono text-2xl font-semibold tabular-nums">
                  {fests.length}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-300">
                  {isVolunteer ? 'Claimed Shifts' : 'Confirmed Passes'}
                </p>
                <p className="mt-1 font-mono text-2xl font-semibold tabular-nums">
                  {isVolunteer ? claimedShiftCount : confirmedCount}
                </p>
              </div>
              {isVolunteer && (
                <div>
                  <p className="text-xs text-slate-300">Verified Hours</p>
                  <p className="mt-1 font-mono text-2xl font-semibold text-amber-300 tabular-nums">
                    {formatHours(totalMinutesLogged)}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      </motion.section>

      {/* Main Content */}
      <main className="mx-auto max-w-7xl space-y-10 px-6 py-10">
        {feedback && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
          >
            {feedback}
          </motion.div>
        )}

        {error && (
          <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            {error}
          </div>
        )}

        {/* Volunteer Crew Spotlight (Discover View) */}
        {isVolunteer && activeView === 'discover' && (
          <motion.section
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, delay: 0.05, ease: [0.16, 1, 0.3, 1] }}
            className="grid overflow-hidden rounded-lg border border-slate-200 bg-white lg:grid-cols-12 lg:items-stretch"
          >
            <div className="relative min-h-[220px] bg-slate-900 lg:col-span-5">
              {!crewImgError ? (
                <img
                  src="/src/assets/images/portal_volunteer_backstage_1795331742513.jpg"
                  alt="Festival production volunteer crew at lighting console"
                  referrerPolicy="no-referrer"
                  onError={() => setCrewImgError(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full items-center justify-center text-slate-400">
                  <Wrench className="h-8 w-8" />
                </div>
              )}
            </div>
            <div className="flex flex-col justify-center p-8 lg:col-span-7">
              <div className="flex items-center gap-2 text-xs font-medium text-amber-700">
                <Wrench className="h-4 w-4" />
                <span>Crew Track Assignment</span>
                <span aria-hidden="true">·</span>
                <span>{user.volunteerTrack || 'General Operations'}</span>
              </div>
              <h2 className="mt-2 text-xl font-bold text-slate-900">
                Production & Backstage Shift Roster
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                Browse open shift blocks with real-time slot capacity, review gear briefings, and
                earn verified service hours checked in by festival operations leads.
              </p>
              <div className="mt-5">
                <Button size="sm" onClick={() => setActiveView('shifts')}>
                  <Clock className="h-3.5 w-3.5" />
                  Open Shift Roster ({shifts.length} scheduled)
                </Button>
              </div>
            </div>
          </motion.section>
        )}

        {/* VOLUNTEER SHIFT ROSTER VIEW */}
        {isVolunteer && activeView === 'shifts' ? (
          <div className="space-y-6">
            <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-5 lg:flex-row lg:items-center">
              <div>
                <h2 className="text-xl font-bold text-slate-900">Volunteer Shift Roster</h2>
                <p className="mt-0.5 text-sm text-slate-500">
                  Claim available production shifts. Completed shifts are verified by operations
                  admins and credited to your service hours.
                </p>
              </div>

              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <select
                  aria-label="Filter shifts by crew track"
                  value={trackFilter}
                  onChange={(e) => setTrackFilter(e.target.value)}
                  className="h-10 rounded-md border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
                >
                  {availableTracks.map((track) => (
                    <option key={track} value={track}>
                      {track === 'ALL' ? 'All Crew Tracks' : track}
                    </option>
                  ))}
                </select>

                <div className="relative w-full sm:w-64">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <Input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search shifts or venues..."
                    className="pl-9"
                  />
                </div>
              </div>
            </div>

            {loading ? (
              <div className="space-y-4">
                {[1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-36 animate-pulse rounded-lg border border-slate-200 bg-white"
                  />
                ))}
              </div>
            ) : displayedShifts.length === 0 ? (
              <div className="rounded-lg border border-slate-200 bg-white px-6 py-16 text-center">
                <Clock className="mx-auto h-8 w-8 text-slate-300" />
                <h3 className="mt-3 text-base font-semibold text-slate-900">
                  No shifts match your filter
                </h3>
                <p className="mt-1 text-sm text-slate-500">
                  Try switching to All Crew Tracks or clearing your search query.
                </p>
              </div>
            ) : (
              <div className="grid gap-5 lg:grid-cols-2">
                {displayedShifts.map((shift, idx) => {
                  const isFull = shift.filledCount >= shift.capacity;
                  const mine = shift.myAssignment;
                  const fillPct = Math.min(
                    100,
                    Math.round((shift.filledCount / shift.capacity) * 100)
                  );

                  return (
                    <motion.article
                      key={shift.id}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{
                        duration: 0.22,
                        delay: idx * 0.04,
                        ease: [0.16, 1, 0.3, 1],
                      }}
                      className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-6"
                    >
                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-medium text-amber-700">{shift.track}</span>
                          <span className="font-mono text-slate-500">
                            {shift.festName} · {shift.festCity}
                          </span>
                        </div>

                        <h3 className="mt-2 text-lg font-bold text-slate-900">{shift.title}</h3>

                        <div className="mt-3 space-y-1.5 text-xs text-slate-600">
                          <p className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                            <Clock className="h-3.5 w-3.5 text-slate-400" />
                            {formatDateTime(shift.startTime)} — {formatDateTime(shift.endTime)}
                          </p>
                          <p className="flex items-center gap-1.5">
                            <MapPin className="h-3.5 w-3.5 text-slate-400" />
                            {shift.location}
                          </p>
                        </div>

                        <p className="mt-3 text-sm leading-relaxed text-slate-600">
                          {shift.instructions}
                        </p>
                      </div>

                      <div className="mt-6 space-y-4 border-t border-slate-100 pt-4">
                        <div>
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-slate-500">Crew Slots Filled</span>
                            <span className="font-mono font-semibold text-slate-900 tabular-nums">
                              {shift.filledCount} / {shift.capacity}
                            </span>
                          </div>
                          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                            <div
                              className="h-full bg-slate-900 transition-all duration-300"
                              style={{ width: `${fillPct}%` }}
                            />
                          </div>
                        </div>

                        {mine ? (
                          <div className="flex items-center justify-between gap-3">
                            <div className="text-xs">
                              {mine.status === 'COMPLETED' ? (
                                <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                                  <CheckCircle2 className="h-4 w-4" />
                                  Completed · {formatHours(mine.minutesLogged)} verified
                                </span>
                              ) : mine.status === 'CHECKED_IN' ? (
                                <span className="inline-flex items-center gap-1.5 font-semibold text-amber-700">
                                  <UserCheck className="h-4 w-4" />
                                  Checked In On-Site
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                                  <Sparkles className="h-3.5 w-3.5" />
                                  Shift Confirmed
                                </span>
                              )}
                            </div>

                            {mine.status !== 'COMPLETED' && (
                              <Button
                                variant="outline"
                                size="sm"
                                disabled={busyId === shift.id}
                                onClick={() => void handleReleaseShift(shift.id, shift.title)}
                              >
                                Release Shift
                              </Button>
                            )}
                          </div>
                        ) : (
                          <Button
                            size="sm"
                            className="w-full"
                            disabled={busyId === shift.id || isFull || shift.status !== 'OPEN'}
                            onClick={() => void handleClaimShift(shift.id, shift.title)}
                          >
                            <Wrench className="h-3.5 w-3.5" />
                            {shift.status !== 'OPEN'
                              ? `Shift ${shift.status}`
                              : isFull
                                ? 'Shift Full'
                                : 'Claim Volunteer Shift'}
                          </Button>
                        )}
                      </div>
                    </motion.article>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          /* FESTIVALS / CREDENTIALS VIEW */
          <>
            <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-center">
              <div>
                <h2 className="text-xl font-bold text-slate-900">
                  {activeView === 'discover'
                    ? 'Upcoming Festival Lineup'
                    : 'My Confirmed Credentials'}
                </h2>
                <p className="mt-0.5 text-sm text-slate-500">
                  {isVolunteer
                    ? 'Register your festival badge, then switch to Shift Roster to claim specific time blocks.'
                    : isJudge
                      ? 'Select your jury evaluation panel to confirm your judging seat.'
                      : 'Select your delegate pass tier to confirm attendance.'}
                </p>
              </div>

              <div className="relative w-full sm:max-w-xs">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search festivals or cities..."
                  className="pl-9"
                />
              </div>
            </div>

            {loading ? (
              <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
                {[1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-96 animate-pulse rounded-lg border border-slate-200 bg-white"
                  />
                ))}
              </div>
            ) : displayedFests.length === 0 ? (
              <div className="rounded-lg border border-slate-200 bg-white px-6 py-16 text-center">
                <Compass className="mx-auto h-8 w-8 text-slate-300" />
                <h3 className="mt-3 text-base font-semibold text-slate-900">
                  {activeView === 'schedule'
                    ? 'No festival credentials confirmed yet'
                    : 'No matching festivals found'}
                </h3>
                <p className="mt-1 text-sm text-slate-500">
                  {activeView === 'schedule'
                    ? 'Browse the festival lineup to reserve your participant pass or volunteer badge.'
                    : 'Try clearing your search query to view all upcoming festivals.'}
                </p>
                {activeView === 'schedule' && (
                  <Button className="mt-5" onClick={() => setActiveView('discover')}>
                    Explore Festivals
                  </Button>
                )}
              </div>
            ) : (
              <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
                {displayedFests.map((fest, idx) => {
                  const currentChoice =
                    selectedChoice[fest.id] || fest.myRegistration?.shiftOrTier || defaultOption;

                  return (
                    <motion.article
                      key={fest.id}
                      initial={{ opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{
                        duration: 0.25,
                        delay: idx * 0.05,
                        ease: [0.16, 1, 0.3, 1],
                      }}
                      className="group flex flex-col overflow-hidden rounded-lg border border-slate-200 bg-white transition-shadow duration-200 hover:shadow-md"
                    >
                      <div className="relative overflow-hidden">
                        <FestCover url={fest.coverImageUrl} name={fest.name} />
                      </div>

                      <div className="flex flex-1 flex-col justify-between p-6">
                        <div>
                          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
                            <span>{fest.category}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {formatDateShort(fest.startDate)}
                            </span>
                          </div>

                          <h3 className="mt-2 text-lg font-bold text-slate-900">{fest.name}</h3>
                          <p className="mt-1.5 line-clamp-2 text-sm leading-relaxed text-slate-600">
                            {fest.description}
                          </p>

                          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-500">
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="h-3.5 w-3.5 text-slate-400" />
                              {fest.venue}, {fest.city}
                            </span>
                            <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                              <Users className="h-3.5 w-3.5 text-slate-400" />
                              {fest.registeredCount} confirmed
                            </span>
                          </div>
                        </div>

                        <div className="mt-6 border-t border-slate-100 pt-4">
                          {fest.myRegistration ? (
                            <div className="space-y-3">
                              <div className="flex items-center justify-between text-xs">
                                <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                                  <Sparkles className="h-3.5 w-3.5" />
                                  Confirmed
                                </span>
                                <span className="font-mono text-slate-600">
                                  {fest.myRegistration.shiftOrTier}
                                </span>
                              </div>
                              <Button
                                variant="outline"
                                size="sm"
                                className="w-full"
                                disabled={busyId === fest.id}
                                onClick={() => void handleWithdraw(fest.id)}
                              >
                                Withdraw Registration
                              </Button>
                            </div>
                          ) : (
                            <div className="space-y-2.5">
                              <select
                                aria-label={`Select pass or shift for ${fest.name}`}
                                value={currentChoice}
                                onChange={(e) =>
                                  setSelectedChoice((prev) => ({
                                    ...prev,
                                    [fest.id]: e.target.value,
                                  }))
                                }
                                className="flex h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
                              >
                                {optionsList.map((opt) => (
                                  <option key={opt} value={opt}>
                                    {opt}
                                  </option>
                                ))}
                              </select>
                              <Button
                                size="sm"
                                className="w-full"
                                disabled={busyId === fest.id}
                                onClick={() => void handleConfirmRegistration(fest.id)}
                              >
                                <Ticket className="h-3.5 w-3.5" />
                                {isVolunteer
                                  ? 'Confirm Volunteer Badge'
                                  : isJudge
                                    ? 'Confirm Jury Seat'
                                    : 'Reserve Festival Pass'}
                              </Button>
                            </div>
                          )}
                        </div>
                      </div>
                    </motion.article>
                  );
                })}
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
