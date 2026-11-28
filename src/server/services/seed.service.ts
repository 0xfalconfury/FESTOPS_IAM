import { count, eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  adminRoles,
  admins,
  auditLogs,
  festRegistrations,
  fests,
  permissions,
  rolePermissions,
  roles,
  shiftAssignments,
  users,
  volunteerShifts,
} from '../../db/schema.ts';
import { hashPassword } from '../utils/crypto.ts';

let seedPromise: Promise<void> | null = null;

const SEED_PERMISSIONS = [
  { code: 'fest:read', module: 'fests', description: 'View festival schedules, venues, and budgets' },
  { code: 'fest:create', module: 'fests', description: 'Create new festival initiatives' },
  { code: 'fest:update', module: 'fests', description: 'Edit festival logistics, venues, and operational status' },
  { code: 'fest:delete', module: 'fests', description: 'Archive or permanently delete festival entries' },
  { code: 'budget:approve', module: 'finance', description: 'Approve or request revision on festival budgets' },
  { code: 'user:approve', module: 'users', description: 'Review, approve, or reject participant and volunteer accounts' },
  { code: 'admin:read', module: 'admins', description: 'View administrator accounts and status' },
  { code: 'admin:create', module: 'admins', description: 'Provision new administrator accounts' },
  { code: 'admin:update', module: 'admins', description: 'Modify admin roles, activation, and MFA flags' },
  { code: 'admin:delete', module: 'admins', description: 'Revoke and remove administrator accounts' },
  { code: 'role:manage', module: 'rbac', description: 'Configure RBAC roles and permission matrices' },
  { code: 'shift:manage', module: 'shifts', description: 'Create volunteer shifts, manage rosters, and verify service hours' },
  { code: 'audit:read', module: 'audit', description: 'Inspect and export immutable IAM and operations audit logs' },
] as const;

const SEED_ROLES = [
  {
    name: 'SUPER_ADMIN',
    description: 'Full unrestricted platform governance across fests, budgets, shifts, IAM, approvals, and audit logs.',
    isSystem: true,
    permissions: SEED_PERMISSIONS.map((p) => p.code),
  },
  {
    name: 'FEST_MANAGER',
    description: 'Operational lead authorized to manage festivals, volunteer shifts, applicant approvals, and audit trails.',
    isSystem: true,
    permissions: [
      'fest:read',
      'fest:create',
      'fest:update',
      'admin:read',
      'user:approve',
      'shift:manage',
      'audit:read',
    ],
  },
  {
    name: 'MODERATOR',
    description: 'Read-only operations reviewer with visibility into festival schedules.',
    isSystem: true,
    permissions: ['fest:read'],
  },
] as const;

async function runIdempotentSeed(): Promise<void> {
  try {
    // 1. Always ensure all permissions exist (supports incremental permission additions)
    await db
      .insert(permissions)
      .values(SEED_PERMISSIONS.map((p) => ({ ...p })))
      .onConflictDoNothing();

    const allPermissions = await db.select().from(permissions);
    const permByCode = new Map(allPermissions.map((p) => [p.code, p.id]));

    // 2. Ensure core roles and default role-permission bindings exist
    const roleByName = new Map<string, string>();
    for (const roleDef of SEED_ROLES) {
      await db
        .insert(roles)
        .values({
          name: roleDef.name,
          description: roleDef.description,
          isSystem: roleDef.isSystem,
        })
        .onConflictDoNothing();

      const [roleRow] = await db
        .select()
        .from(roles)
        .where(eq(roles.name, roleDef.name))
        .limit(1);

      if (roleRow) {
        roleByName.set(roleDef.name, roleRow.id);
        const rpValues = roleDef.permissions
          .map((code) => permByCode.get(code))
          .filter((id): id is string => Boolean(id))
          .map((permissionId) => ({
            roleId: roleRow.id,
            permissionId,
          }));

        if (rpValues.length > 0) {
          await db.insert(rolePermissions).values(rpValues).onConflictDoNothing();
        }
      }
    }

    // 3. Seed Enterprise Admin Accounts if none exist yet
    const [{ value: existingAdminCount }] = await db.select({ value: count() }).from(admins);
    const defaultPasswordHash = await hashPassword('FestOps!2026');

    let superAdminId: string | null = null;
    let managerAdminId: string | null = null;

    if (existingAdminCount === 0) {
      const seedAdminsData = [
        {
          email: 'superadmin@festops.io',
          fullName: 'Elena Vance',
          title: 'VP of Global Festival Operations',
          passwordHash: defaultPasswordHash,
          isActive: true,
          isMfaEnabled: true,
          roleName: 'SUPER_ADMIN',
        },
        {
          email: 'manager@festops.io',
          fullName: 'Marcus Chen',
          title: 'Senior Festival Producer',
          passwordHash: defaultPasswordHash,
          isActive: true,
          isMfaEnabled: true,
          roleName: 'FEST_MANAGER',
        },
        {
          email: 'moderator@festops.io',
          fullName: 'Priya Nair',
          title: 'Compliance & Venue Reviewer',
          passwordHash: defaultPasswordHash,
          isActive: true,
          isMfaEnabled: false,
          roleName: 'MODERATOR',
        },
        {
          email: 'suspended@festops.io',
          fullName: 'Julian Mercer',
          title: 'Former Regional Coordinator',
          passwordHash: defaultPasswordHash,
          isActive: false,
          isMfaEnabled: false,
          roleName: 'FEST_MANAGER',
        },
      ];

      for (const adm of seedAdminsData) {
        await db
          .insert(admins)
          .values({
            email: adm.email,
            fullName: adm.fullName,
            title: adm.title,
            passwordHash: adm.passwordHash,
            isActive: adm.isActive,
            isMfaEnabled: adm.isMfaEnabled,
          })
          .onConflictDoNothing();

        const [adminRow] = await db
          .select()
          .from(admins)
          .where(eq(admins.email, adm.email))
          .limit(1);

        if (adminRow) {
          if (adm.email === 'superadmin@festops.io') superAdminId = adminRow.id;
          if (adm.email === 'manager@festops.io') managerAdminId = adminRow.id;

          const rId = roleByName.get(adm.roleName);
          if (rId) {
            await db
              .insert(adminRoles)
              .values({
                adminId: adminRow.id,
                roleId: rId,
                assignedBy: superAdminId ?? adminRow.id,
              })
              .onConflictDoNothing();
          }
        }
      }
    } else {
      const [sa] = await db
        .select({ id: admins.id })
        .from(admins)
        .where(eq(admins.email, 'superadmin@festops.io'))
        .limit(1);
      const [fm] = await db
        .select({ id: admins.id })
        .from(admins)
        .where(eq(admins.email, 'manager@festops.io'))
        .limit(1);
      superAdminId = sa?.id ?? null;
      managerAdminId = fm?.id ?? null;
    }

    // 4. Seed Initial Festivals if none exist yet
    const [{ value: existingFestCount }] = await db.select({ value: count() }).from(fests);
    if (existingFestCount === 0) {
      await db
        .insert(fests)
        .values([
          {
            slug: 'sonic-horizon-2026',
            name: 'Sonic Horizon Music & Arts Fest',
            category: 'Music & Arts',
            venue: 'Marina Waterfront Amphitheater',
            city: 'Singapore',
            startDate: new Date('2026-12-12T10:00:00Z'),
            endDate: new Date('2026-12-14T23:00:00Z'),
            expectedAttendance: 28500,
            estimatedBudgetCents: 145000000,
            allocatedBudgetCents: 145000000,
            feesStageStatus: 'FEES_APPROVED',
            feesFeedback: 'Stage rigging, vendor permits, and security allocations verified.',
            feesReviewedBy: managerAdminId ?? superAdminId,
            feesReviewedAt: new Date(Date.now() - 86400000 * 3),
            budgetStatus: 'APPROVED',
            status: 'ACTIVE',
            coverImageUrl: '/src/assets/images/fest_sonic_horizon_1794932971579.jpg',
            description:
              'Three-day international acoustic, electronic, and architectural light festival spanning four waterfront stages.',
            createdBy: managerAdminId ?? superAdminId,
            approvedBy: superAdminId,
          },
          {
            slug: 'pacific-design-biennale-2027',
            name: 'Pacific Design & Spatial Tech Biennale',
            category: 'Design & Tech',
            venue: 'Harborfront Convention Pavilion',
            city: 'Tokyo',
            startDate: new Date('2027-02-18T09:00:00Z'),
            endDate: new Date('2027-02-21T19:00:00Z'),
            expectedAttendance: 14200,
            estimatedBudgetCents: 82500000,
            allocatedBudgetCents: 82500000,
            feesStageStatus: 'PENDING_FEES_REVIEW',
            budgetStatus: 'PENDING',
            status: 'PLANNING',
            coverImageUrl: '/src/assets/images/fest_design_biennale_1794932972165.jpg',
            description:
              'Curated industrial design, spatial computing, and kinetic sound installation exhibition for 120 studios.',
            createdBy: managerAdminId ?? superAdminId,
            approvedBy: null,
          },
          {
            slug: 'solstice-timber-pavilion-2027',
            name: 'Solstice Timber Pavilion Gathering',
            category: 'Cultural Summit',
            venue: 'Botanical Forest Clearing',
            city: 'Kyoto',
            startDate: new Date('2027-04-08T12:00:00Z'),
            endDate: new Date('2027-04-10T22:00:00Z'),
            expectedAttendance: 6400,
            estimatedBudgetCents: 41000000,
            allocatedBudgetCents: 41000000,
            feesStageStatus: 'REVISION_REQUESTED',
            budgetStatus: 'REVISION_REQUIRED',
            budgetFeedback:
              'Please itemize timber acoustic truss rigging fees and cap contingency reserve at 8%.',
            status: 'PLANNING',
            coverImageUrl: '/src/assets/images/login_fest_pavilion_1794932970992.jpg',
            description:
              'Intimate timber-truss acoustic showcase celebrating contemporary craft, gastronomy, and folk ensembles.',
            createdBy: superAdminId,
            approvedBy: null,
          },
        ])
        .onConflictDoNothing();
    }

    // 5. Seed Participant & Volunteer Accounts (Pending, Approved, Rejected)
    const [{ value: existingUserCount }] = await db.select({ value: count() }).from(users);
    if (existingUserCount === 0) {
      const seedUsers = [
        {
          email: 'participant.approved@festops.io',
          fullName: 'Maya Lin',
          phone: '+65 9124 8810',
          organization: 'Studio Kinetix',
          passwordHash: defaultPasswordHash,
          userType: 'PARTICIPANT',
          volunteerTrack: null,
          motivation: 'Exhibiting spatial audio installations and attending main-stage workshops.',
          approvalStatus: 'APPROVED',
          rejectionReason: null,
          reviewedBy: superAdminId,
          reviewedAt: new Date(Date.now() - 86400000 * 2),
        },
        {
          email: 'volunteer.approved@festops.io',
          fullName: 'Devon Brooks',
          phone: '+65 8832 1904',
          organization: 'Singapore Tech Collective',
          passwordHash: defaultPasswordHash,
          userType: 'VOLUNTEER',
          volunteerTrack: 'Audio/Visual Crew',
          motivation: '7 years live sound engineering experience; ready to support amphitheater rigs.',
          approvalStatus: 'APPROVED',
          rejectionReason: null,
          reviewedBy: superAdminId,
          reviewedAt: new Date(Date.now() - 86400000),
        },
        {
          email: 'participant.pending@festops.io',
          fullName: 'Sora Takahashi',
          phone: '+81 90 4421 9088',
          organization: 'Kyoto University of Arts',
          passwordHash: defaultPasswordHash,
          userType: 'PARTICIPANT',
          volunteerTrack: null,
          motivation: 'Applying for delegate access to the Pacific Design & Spatial Tech Biennale.',
          approvalStatus: 'PENDING',
          rejectionReason: null,
          reviewedBy: null,
          reviewedAt: null,
        },
        {
          email: 'volunteer.pending@festops.io',
          fullName: "Liam O'Connor",
          phone: '+65 9440 2219',
          organization: 'Apex Sound Crew',
          passwordHash: defaultPasswordHash,
          userType: 'VOLUNTEER',
          volunteerTrack: 'Stage Logistics',
          motivation: 'Available for full 3-day load-in, stage turnovers, and artist hospitality.',
          approvalStatus: 'PENDING',
          rejectionReason: null,
          reviewedBy: null,
          reviewedAt: null,
        },
        {
          email: 'rejected.user@festops.io',
          fullName: 'Nadia Patel',
          phone: '+65 8112 7731',
          organization: 'Unverified Collective',
          passwordHash: defaultPasswordHash,
          userType: 'PARTICIPANT',
          volunteerTrack: null,
          motivation: 'Requesting press and backstage credentials.',
          approvalStatus: 'REJECTED',
          rejectionReason: 'Press accreditation requires verified editorial credentials.',
          reviewedBy: superAdminId,
          reviewedAt: new Date(Date.now() - 43200000),
        },
      ];

      await db.insert(users).values(seedUsers).onConflictDoNothing();

      // Seed initial registrations for the approved participant and volunteer
      const [approvedParticipant] = await db
        .select()
        .from(users)
        .where(eq(users.email, 'participant.approved@festops.io'))
        .limit(1);
      const [approvedVolunteer] = await db
        .select()
        .from(users)
        .where(eq(users.email, 'volunteer.approved@festops.io'))
        .limit(1);
      const [sonicFest] = await db
        .select()
        .from(fests)
        .where(eq(fests.slug, 'sonic-horizon-2026'))
        .limit(1);

      if (sonicFest) {
        const regs = [];
        if (approvedParticipant) {
          regs.push({
            festId: sonicFest.id,
            userId: approvedParticipant.id,
            roleType: 'PARTICIPANT',
            shiftOrTier: 'All-Access Delegate Pass',
            status: 'CONFIRMED',
          });
        }
        if (approvedVolunteer) {
          regs.push({
            festId: sonicFest.id,
            userId: approvedVolunteer.id,
            roleType: 'VOLUNTEER',
            shiftOrTier: 'Audio/Visual Crew · Main Stage',
            status: 'CONFIRMED',
          });
        }
        if (regs.length > 0) {
          await db.insert(festRegistrations).values(regs).onConflictDoNothing();
        }
      }
    }

    // Ensure sample Judge accounts exist idempotently (supports incremental upgrades)
    await db
      .insert(users)
      .values([
        {
          email: 'judge.approved@festops.io',
          fullName: 'Dr. Aris Thorne',
          phone: '+65 9610 3380',
          organization: 'Asia-Pacific Sound & Design Council',
          passwordHash: defaultPasswordHash,
          userType: 'JUDGE',
          volunteerTrack: 'Spatial & Industrial Design',
          motivation:
            'Principal jury chair across 14 international spatial audio and architectural design biennales.',
          approvalStatus: 'APPROVED',
          rejectionReason: null,
          reviewedBy: superAdminId,
          reviewedAt: new Date(Date.now() - 86400000),
        },
        {
          email: 'judge.pending@festops.io',
          fullName: 'Elena Rostova',
          phone: '+65 9204 7152',
          organization: 'Nordic Electronic Arts Conservatory',
          passwordHash: defaultPasswordHash,
          userType: 'JUDGE',
          volunteerTrack: 'Sound & Electronic Arts',
          motivation:
            'Sound artist and competition adjudicator applying for the Main Amphitheater jury panel.',
          approvalStatus: 'PENDING',
          rejectionReason: null,
          reviewedBy: null,
          reviewedAt: null,
        },
      ])
      .onConflictDoNothing();

    // 6. Seed Volunteer Shifts & Assignments if none exist yet
    const [{ value: existingShiftCount }] = await db
      .select({ value: count() })
      .from(volunteerShifts);

    if (existingShiftCount === 0) {
      const allFests = await db.select().from(fests);
      const festBySlug = new Map(allFests.map((f) => [f.slug, f]));
      const sonic = festBySlug.get('sonic-horizon-2026') ?? allFests[0];
      const design = festBySlug.get('pacific-design-biennale-2027') ?? allFests[1] ?? sonic;
      const solstice = festBySlug.get('solstice-timber-pavilion-2027') ?? allFests[2] ?? sonic;

      if (sonic) {
        const insertedShifts = await db
          .insert(volunteerShifts)
          .values([
            {
              festId: sonic.id,
              title: 'Main Stage Audio Load-In & Soundcheck',
              track: 'Audio/Visual Crew',
              location: 'Marina Waterfront · Main Amphitheater',
              startTime: new Date('2026-12-12T07:00:00Z'),
              endTime: new Date('2026-12-12T11:00:00Z'),
              capacity: 8,
              status: 'OPEN',
              instructions:
                'Report to Backstage Gate B with steel-toe boots and high-vis vest. Assist FOH engineers with line-array cabling and monitor wedges.',
              createdBy: managerAdminId ?? superAdminId,
            },
            {
              festId: sonic.id,
              title: 'Twilight Lighting Cue & Projection Desk',
              track: 'Audio/Visual Crew',
              location: 'Marina Waterfront · Control Tower 2',
              startTime: new Date('2026-12-12T17:00:00Z'),
              endTime: new Date('2026-12-12T22:00:00Z'),
              capacity: 6,
              status: 'OPEN',
              instructions:
                'Coordinate DMX console patches and laser safety perimeter checks with the lighting director prior to doors opening.',
              createdBy: managerAdminId ?? superAdminId,
            },
            {
              festId: sonic.id,
              title: 'VIP Artist Lounge & Gate Concierge',
              track: 'Guest Concierge',
              location: 'Marina Waterfront · North Pavilion Gate',
              startTime: new Date('2026-12-13T11:00:00Z'),
              endTime: new Date('2026-12-13T16:00:00Z'),
              capacity: 10,
              status: 'OPEN',
              instructions:
                'Verify artist wristband credentials, issue backstage lanyards, and escort speakers to green-room briefing pods.',
              createdBy: superAdminId,
            },
            {
              festId: (design ?? sonic).id,
              title: 'Spatial Exhibition Rigging & Wayfinding',
              track: 'Stage Logistics',
              location: 'Harborfront Pavilion · Hall A',
              startTime: new Date('2027-02-18T08:00:00Z'),
              endTime: new Date('2027-02-18T13:00:00Z'),
              capacity: 12,
              status: 'OPEN',
              instructions:
                'Support studio teams with acoustic panel placement, power-drop routing, and crowd-flow stanchions.',
              createdBy: managerAdminId ?? superAdminId,
            },
            {
              festId: (solstice ?? sonic).id,
              title: 'Timber Pavilion Safety & Crowd Operations',
              track: 'Safety & Crowd Operations',
              location: 'Botanical Clearing · East Perimeter',
              startTime: new Date('2027-04-08T13:00:00Z'),
              endTime: new Date('2027-04-08T18:00:00Z'),
              capacity: 8,
              status: 'OPEN',
              instructions:
                'Maintain radio check-ins on Channel 4, monitor acoustic clearing capacity, and guide attendees to hydration stations.',
              createdBy: superAdminId,
            },
          ])
          .returning();

        const [approvedVolunteer] = await db
          .select()
          .from(users)
          .where(eq(users.email, 'volunteer.approved@festops.io'))
          .limit(1);

        if (approvedVolunteer && insertedShifts.length >= 2) {
          await db
            .insert(shiftAssignments)
            .values([
              {
                shiftId: insertedShifts[0].id,
                userId: approvedVolunteer.id,
                status: 'COMPLETED',
                checkedInAt: new Date(Date.now() - 86400000 * 2),
                completedAt: new Date(Date.now() - 86400000 * 2 + 240 * 60000),
                minutesLogged: 240,
                notes: 'Completed pre-show audio rig verification ahead of schedule.',
              },
              {
                shiftId: insertedShifts[1].id,
                userId: approvedVolunteer.id,
                status: 'ASSIGNED',
                minutesLogged: 0,
                notes: null,
              },
            ])
            .onConflictDoNothing();
        }
      }
    }

    // 7. Seed Initial Audit Trail Events if none exist yet
    const [{ value: existingAuditCount }] = await db
      .select({ value: count() })
      .from(auditLogs);

    if (existingAuditCount === 0) {
      const now = Date.now();
      await db.insert(auditLogs).values([
        {
          actorType: 'ADMIN',
          actorId: superAdminId,
          actorEmail: 'superadmin@festops.io',
          actorName: 'Elena Vance',
          action: 'BUDGET_DECISION',
          module: 'finance',
          outcome: 'SUCCESS',
          targetType: 'fest',
          summary: 'Approved $1,450,000 operational budget for Sonic Horizon Music & Arts Fest.',
          metadata: { decision: 'APPROVED', festSlug: 'sonic-horizon-2026' },
          ipAddress: '10.24.0.14',
          userAgent: 'FestOps Governance Console',
          createdAt: new Date(now - 3600000 * 18),
        },
        {
          actorType: 'ADMIN',
          actorId: superAdminId,
          actorEmail: 'superadmin@festops.io',
          actorName: 'Elena Vance',
          action: 'USER_APPROVAL_DECISION',
          module: 'users',
          outcome: 'SUCCESS',
          targetType: 'user',
          summary: 'Approved VOLUNTEER account for Devon Brooks (volunteer.approved@festops.io).',
          metadata: { decision: 'APPROVED', userType: 'VOLUNTEER', track: 'Audio/Visual Crew' },
          ipAddress: '10.24.0.14',
          userAgent: 'FestOps Governance Console',
          createdAt: new Date(now - 3600000 * 12),
        },
        {
          actorType: 'ADMIN',
          actorId: superAdminId,
          actorEmail: 'superadmin@festops.io',
          actorName: 'Elena Vance',
          action: 'USER_APPROVAL_DECISION',
          module: 'users',
          outcome: 'DENIED',
          targetType: 'user',
          summary: 'Rejected PARTICIPANT application for Nadia Patel (unverified editorial credentials).',
          metadata: { decision: 'REJECTED', userType: 'PARTICIPANT' },
          ipAddress: '10.24.0.14',
          userAgent: 'FestOps Governance Console',
          createdAt: new Date(now - 3600000 * 9),
        },
        {
          actorType: 'ADMIN',
          actorId: managerAdminId,
          actorEmail: 'manager@festops.io',
          actorName: 'Marcus Chen',
          action: 'SHIFT_CREATED',
          module: 'shifts',
          outcome: 'SUCCESS',
          targetType: 'volunteer_shift',
          summary: 'Published Main Stage Audio Load-In & Soundcheck shift (capacity 8).',
          metadata: { track: 'Audio/Visual Crew', capacity: 8 },
          ipAddress: '10.24.0.22',
          userAgent: 'FestOps Governance Console',
          createdAt: new Date(now - 3600000 * 5),
        },
        {
          actorType: 'VOLUNTEER',
          actorId: null,
          actorEmail: 'volunteer.approved@festops.io',
          actorName: 'Devon Brooks',
          action: 'SHIFT_CLAIMED',
          module: 'shifts',
          outcome: 'SUCCESS',
          targetType: 'volunteer_shift',
          summary: 'Claimed volunteer shift "Twilight Lighting Cue & Projection Desk".',
          metadata: { track: 'Audio/Visual Crew' },
          ipAddress: '172.16.4.8',
          userAgent: 'FestOps Volunteer Portal',
          createdAt: new Date(now - 3600000 * 2),
        },
      ]);
    }
  } catch (error) {
    console.error('Idempotent seed failed:', error);
    seedPromise = null;
    throw new Error('Failed to initialize default IAM and portal data.', { cause: error });
  }
}

export async function ensureSeeded(): Promise<void> {
  if (!seedPromise) {
    seedPromise = runIdempotentSeed();
  }
  return seedPromise;
}
