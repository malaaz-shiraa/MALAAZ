export const organizationDto = (row) => ({
  id: row.id,
  name: row.name,
  isActive: row.isActive,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
  counts: row._count
    ? { memberships: row._count.memberships, centers: row._count.centers }
    : undefined,
});
export const membershipDto = (row) => ({
  id: row.id,
  role: row.role,
  isActive: row.isActive,
  organization: row.organization
    ? {
        id: row.organization.id,
        name: row.organization.name,
        isActive: row.organization.isActive,
      }
    : undefined,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});
export const staffDto = (row) => ({
  id: row.id,
  username: row.usernameNormalized,
  displayName: row.displayName,
  isActive: row.isActive,
  isPlatformAdmin: row.isPlatformAdmin,
  lastLoginAt: row.lastLoginAt?.toISOString() ?? null,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
  memberships: row.memberships?.map(membershipDto) ?? [],
});
export const auditDto = (row) => ({
  id: row.id,
  action: row.action,
  targetType: row.targetType,
  targetId: row.targetId,
  metadata: row.metadata,
  createdAt: row.createdAt.toISOString(),
  actor: row.actor
    ? { id: row.actor.id, displayName: row.actor.displayName }
    : undefined,
});
