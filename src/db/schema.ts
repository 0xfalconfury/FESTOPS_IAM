import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

// 1. Roles Table: System & Custom RBAC Roles
export const roles = pgTable(
  'roles',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: varchar('name', { length: 64 }).notNull().unique(),
    description: text('description').notNull(),
    isSystem: boolean('is_system').default(false).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_roles_name').on(table.name)]
);

// 2. Permissions Table: Granular Domain Capability Codes
export const permissions = pgTable(
  'permissions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    code: varchar('code', { length: 100 }).notNull().unique(),
    module: varchar('module', { length: 50 }).notNull(),
    description: text('description').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_permissions_code').on(table.code),
    index('idx_permissions_module').on(table.module),
  ]
);

// 3. Role-Permissions Junction Table (Many-to-Many)
export const rolePermissions = pgTable(
  'role_permissions',
  {
    roleId: uuid('role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
    permissionId: uuid('permission_id')
      .notNull()
      .references(() => permissions.id, { onDelete: 'cascade' }),
    assignedAt: timestamp('assigned_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.roleId, table.permissionId], name: 'pk_role_permissions' }),
    index('idx_role_permissions_role_id').on(table.roleId),
    index('idx_role_permissions_permission_id').on(table.permissionId),
  ]
);

// 4. Admins Table: Core IAM Identities, Status, MFA & Audit Timestamps
export const admins = pgTable(
  'admins',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    firebaseUid: text('firebase_uid').unique(),
    email: varchar('email', { length: 255 }).notNull().unique(),
    fullName: varchar('full_name', { length: 150 }).notNull(),
    title: varchar('title', { length: 120 }).default('Operations Administrator').notNull(),
    passwordHash: text('password_hash'),
    isActive: boolean('is_active').default(true).notNull(),
    isMfaEnabled: boolean('is_mfa_enabled').default(false).notNull(),
    failedLoginAttempts: integer('failed_login_attempts').default(0).notNull(),
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_admins_email').on(table.email),
    index('idx_admins_is_active').on(table.isActive),
    index('idx_admins_firebase_uid').on(table.firebaseUid),
  ]
);

// 5. Admin-Roles Junction Table (Multi-role assignment per admin)
export const adminRoles = pgTable(
  'admin_roles',
  {
    adminId: uuid('admin_id')
      .notNull()
      .references(() => admins.id, { onDelete: 'cascade' }),
    roleId: uuid('role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
    assignedBy: uuid('assigned_by').references(() => admins.id, { onDelete: 'set null' }),
    assignedAt: timestamp('assigned_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.adminId, table.roleId], name: 'pk_admin_roles' }),
    index('idx_admin_roles_admin_id').on(table.adminId),
    index('idx_admin_roles_role_id').on(table.roleId),
  ]
);

// 6. Refresh Tokens Table: Hashed Admin Tokens & Rotation Family Tracking
export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    adminId: uuid('admin_id')
      .notNull()
      .references(() => admins.id, { onDelete: 'cascade' }),
    tokenHash: varchar('token_hash', { length: 128 }).notNull().unique(),
    familyId: uuid('family_id').notNull(),
    userAgent: text('user_agent'),
    ipAddress: varchar('ip_address', { length: 64 }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    replacedByTokenId: uuid('replaced_by_token_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_refresh_tokens_admin_id').on(table.adminId),
    index('idx_refresh_tokens_token_hash').on(table.tokenHash),
    index('idx_refresh_tokens_family_id').on(table.familyId),
    index('idx_refresh_tokens_expires_at').on(table.expiresAt),
  ]
);

// 7. Fests Table: Core Festival Operations Domain Entity
export const fests = pgTable(
  'fests',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    slug: varchar('slug', { length: 120 }).notNull().unique(),
    name: varchar('name', { length: 180 }).notNull(),
    category: varchar('category', { length: 64 }).notNull(),
    venue: varchar('venue', { length: 180 }).notNull(),
    city: varchar('city', { length: 100 }).notNull(),
    startDate: timestamp('start_date', { withTimezone: true }).notNull(),
    endDate: timestamp('end_date', { withTimezone: true }).notNull(),
    expectedAttendance: integer('expected_attendance').default(0).notNull(),
    estimatedBudgetCents: integer('estimated_budget_cents').default(0).notNull(),
    allocatedBudgetCents: integer('allocated_budget_cents').default(0).notNull(),
    feesStageStatus: varchar('fees_stage_status', { length: 32 })
      .default('PENDING_FEES_REVIEW')
      .notNull(),
    feesFeedback: text('fees_feedback'),
    feesReviewedBy: uuid('fees_reviewed_by').references(() => admins.id, { onDelete: 'set null' }),
    feesReviewedAt: timestamp('fees_reviewed_at', { withTimezone: true }),
    budgetStatus: varchar('budget_status', { length: 32 }).default('PENDING').notNull(),
    budgetFeedback: text('budget_feedback'),
    status: varchar('status', { length: 32 }).default('PLANNING').notNull(),
    coverImageUrl: text('cover_image_url'),
    description: text('description').notNull(),
    createdBy: uuid('created_by').references(() => admins.id, { onDelete: 'set null' }),
    approvedBy: uuid('approved_by').references(() => admins.id, { onDelete: 'set null' }),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    deletedBy: uuid('deleted_by').references(() => admins.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_fests_created_by').on(table.createdBy),
    index('idx_fests_status').on(table.status),
    index('idx_fests_budget_status').on(table.budgetStatus),
    index('idx_fests_fees_stage_status').on(table.feesStageStatus),
    index('idx_fests_deleted_at').on(table.deletedAt),
    index('idx_fests_start_date').on(table.startDate),
  ]
);

// 8. Portal Users Table: Participants & Volunteers Requiring Admin Approval
export const users = pgTable(
  'users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    firebaseUid: text('firebase_uid').unique(),
    email: varchar('email', { length: 255 }).notNull().unique(),
    fullName: varchar('full_name', { length: 150 }).notNull(),
    phone: varchar('phone', { length: 40 }),
    organization: varchar('organization', { length: 150 }).default('Independent').notNull(),
    passwordHash: text('password_hash'),
    userType: varchar('user_type', { length: 32 }).default('PARTICIPANT').notNull(),
    volunteerTrack: varchar('volunteer_track', { length: 100 }),
    motivation: text('motivation'),
    approvalStatus: varchar('approval_status', { length: 32 }).default('PENDING').notNull(),
    rejectionReason: text('rejection_reason'),
    reviewedBy: uuid('reviewed_by').references(() => admins.id, { onDelete: 'set null' }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_users_email').on(table.email),
    index('idx_users_type').on(table.userType),
    index('idx_users_approval_status').on(table.approvalStatus),
    index('idx_users_reviewed_by').on(table.reviewedBy),
  ]
);

// 9. User Refresh Tokens Table: Session Rotation for Approved Participants & Volunteers
export const userRefreshTokens = pgTable(
  'user_refresh_tokens',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: varchar('token_hash', { length: 128 }).notNull().unique(),
    familyId: uuid('family_id').notNull(),
    userAgent: text('user_agent'),
    ipAddress: varchar('ip_address', { length: 64 }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    replacedByTokenId: uuid('replaced_by_token_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_user_refresh_tokens_user_id').on(table.userId),
    index('idx_user_refresh_tokens_token_hash').on(table.tokenHash),
    index('idx_user_refresh_tokens_family_id').on(table.familyId),
  ]
);

// 10. Fest Registrations Table: Approved Participants & Volunteers Joining Fests
export const festRegistrations = pgTable(
  'fest_registrations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    festId: uuid('fest_id')
      .notNull()
      .references(() => fests.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    roleType: varchar('role_type', { length: 32 }).notNull(),
    shiftOrTier: varchar('shift_or_tier', { length: 100 }).notNull(),
    status: varchar('status', { length: 32 }).default('CONFIRMED').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_fest_registrations_fest_user').on(table.festId, table.userId),
    index('idx_fest_registrations_fest_id').on(table.festId),
    index('idx_fest_registrations_user_id').on(table.userId),
  ]
);

// 11. Volunteer Shifts Table: Time-Bound Crew Shifts with Capacity Limits
export const volunteerShifts = pgTable(
  'volunteer_shifts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    festId: uuid('fest_id')
      .notNull()
      .references(() => fests.id, { onDelete: 'cascade' }),
    title: varchar('title', { length: 160 }).notNull(),
    track: varchar('track', { length: 100 }).notNull(),
    location: varchar('location', { length: 160 }).notNull(),
    startTime: timestamp('start_time', { withTimezone: true }).notNull(),
    endTime: timestamp('end_time', { withTimezone: true }).notNull(),
    capacity: integer('capacity').default(10).notNull(),
    status: varchar('status', { length: 32 }).default('OPEN').notNull(),
    instructions: text('instructions').notNull(),
    createdBy: uuid('created_by').references(() => admins.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_volunteer_shifts_fest_id').on(table.festId),
    index('idx_volunteer_shifts_track').on(table.track),
    index('idx_volunteer_shifts_status').on(table.status),
    index('idx_volunteer_shifts_start_time').on(table.startTime),
  ]
);

// 12. Shift Assignments Table: Volunteer Claims, Check-In & Verified Service Minutes
export const shiftAssignments = pgTable(
  'shift_assignments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    shiftId: uuid('shift_id')
      .notNull()
      .references(() => volunteerShifts.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: varchar('status', { length: 32 }).default('ASSIGNED').notNull(),
    checkedInAt: timestamp('checked_in_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    minutesLogged: integer('minutes_logged').default(0).notNull(),
    notes: text('notes'),
    assignedAt: timestamp('assigned_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_shift_assignments_shift_user').on(table.shiftId, table.userId),
    index('idx_shift_assignments_shift_id').on(table.shiftId),
    index('idx_shift_assignments_user_id').on(table.userId),
    index('idx_shift_assignments_status').on(table.status),
  ]
);

// 13. Audit Logs Table: Immutable Security & Operations Event Ledger
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    actorType: varchar('actor_type', { length: 32 }).notNull(),
    actorId: uuid('actor_id'),
    actorEmail: varchar('actor_email', { length: 255 }).notNull(),
    actorName: varchar('actor_name', { length: 150 }).notNull(),
    action: varchar('action', { length: 100 }).notNull(),
    module: varchar('module', { length: 50 }).notNull(),
    outcome: varchar('outcome', { length: 24 }).default('SUCCESS').notNull(),
    targetType: varchar('target_type', { length: 64 }),
    targetId: varchar('target_id', { length: 120 }),
    summary: text('summary').notNull(),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    ipAddress: varchar('ip_address', { length: 64 }),
    userAgent: text('user_agent'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_audit_logs_created_at').on(table.createdAt),
    index('idx_audit_logs_module').on(table.module),
    index('idx_audit_logs_action').on(table.action),
    index('idx_audit_logs_outcome').on(table.outcome),
    index('idx_audit_logs_actor_email').on(table.actorEmail),
  ]
);

// Relational Definitions
export const rolesRelations = relations(roles, ({ many }) => ({
  rolePermissions: many(rolePermissions),
  adminRoles: many(adminRoles),
}));

export const permissionsRelations = relations(permissions, ({ many }) => ({
  rolePermissions: many(rolePermissions),
}));

export const rolePermissionsRelations = relations(rolePermissions, ({ one }) => ({
  role: one(roles, {
    fields: [rolePermissions.roleId],
    references: [roles.id],
  }),
  permission: one(permissions, {
    fields: [rolePermissions.permissionId],
    references: [permissions.id],
  }),
}));

export const adminsRelations = relations(admins, ({ many }) => ({
  adminRoles: many(adminRoles, { relationName: 'adminAssignedRoles' }),
  refreshTokens: many(refreshTokens),
  createdFests: many(fests, { relationName: 'festCreator' }),
  approvedFests: many(fests, { relationName: 'festApprover' }),
  feesReviewedFests: many(fests, { relationName: 'festFeesReviewer' }),
  deletedFests: many(fests, { relationName: 'festDeleter' }),
  reviewedUsers: many(users, { relationName: 'userReviewer' }),
  createdShifts: many(volunteerShifts, { relationName: 'shiftCreator' }),
}));

export const adminRolesRelations = relations(adminRoles, ({ one }) => ({
  admin: one(admins, {
    fields: [adminRoles.adminId],
    references: [admins.id],
    relationName: 'adminAssignedRoles',
  }),
  role: one(roles, {
    fields: [adminRoles.roleId],
    references: [roles.id],
  }),
  assigner: one(admins, {
    fields: [adminRoles.assignedBy],
    references: [admins.id],
    relationName: 'roleAssigner',
  }),
}));

export const refreshTokensRelations = relations(refreshTokens, ({ one }) => ({
  admin: one(admins, {
    fields: [refreshTokens.adminId],
    references: [admins.id],
  }),
}));

export const festsRelations = relations(fests, ({ one, many }) => ({
  creator: one(admins, {
    fields: [fests.createdBy],
    references: [admins.id],
    relationName: 'festCreator',
  }),
  approver: one(admins, {
    fields: [fests.approvedBy],
    references: [admins.id],
    relationName: 'festApprover',
  }),
  feesReviewer: one(admins, {
    fields: [fests.feesReviewedBy],
    references: [admins.id],
    relationName: 'festFeesReviewer',
  }),
  deleter: one(admins, {
    fields: [fests.deletedBy],
    references: [admins.id],
    relationName: 'festDeleter',
  }),
  registrations: many(festRegistrations),
  shifts: many(volunteerShifts),
}));

export const usersRelations = relations(users, ({ one, many }) => ({
  reviewer: one(admins, {
    fields: [users.reviewedBy],
    references: [admins.id],
    relationName: 'userReviewer',
  }),
  refreshTokens: many(userRefreshTokens),
  registrations: many(festRegistrations),
  shiftAssignments: many(shiftAssignments),
}));

export const userRefreshTokensRelations = relations(userRefreshTokens, ({ one }) => ({
  user: one(users, {
    fields: [userRefreshTokens.userId],
    references: [users.id],
  }),
}));

export const festRegistrationsRelations = relations(festRegistrations, ({ one }) => ({
  fest: one(fests, {
    fields: [festRegistrations.festId],
    references: [fests.id],
  }),
  user: one(users, {
    fields: [festRegistrations.userId],
    references: [users.id],
  }),
}));

export const volunteerShiftsRelations = relations(volunteerShifts, ({ one, many }) => ({
  fest: one(fests, {
    fields: [volunteerShifts.festId],
    references: [fests.id],
  }),
  creator: one(admins, {
    fields: [volunteerShifts.createdBy],
    references: [admins.id],
    relationName: 'shiftCreator',
  }),
  assignments: many(shiftAssignments),
}));

export const shiftAssignmentsRelations = relations(shiftAssignments, ({ one }) => ({
  shift: one(volunteerShifts, {
    fields: [shiftAssignments.shiftId],
    references: [volunteerShifts.id],
  }),
  user: one(users, {
    fields: [shiftAssignments.userId],
    references: [users.id],
  }),
}));
