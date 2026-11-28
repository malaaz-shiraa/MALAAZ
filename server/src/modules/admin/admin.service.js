import { ApiError, conflict, notFound } from '../../lib/api-error.js';
import { hashStaffPassword } from '../auth/auth.service.js';
import { auditDto, organizationDto, staffDto } from './admin.dto.js';

const organizationInclude = {
  _count: { select: { memberships: true, centers: true } },
};
const staffSelect = {
  id: true,
  usernameNormalized: true,
  displayName: true,
  isActive: true,
  isPlatformAdmin: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
  memberships: {
    include: {
      organization: { select: { id: true, name: true, isActive: true } },
    },
    orderBy: { createdAt: 'asc' },
  },
};
const pagination = (query) => ({
  skip: (query.page - 1) * query.pageSize,
  take: query.pageSize,
});
const meta = (query, total) => ({
  page: query.page,
  pageSize: query.pageSize,
  total,
  totalPages: Math.ceil(total / query.pageSize),
});
function safeMetadata(before, after) {
  return { before, after };
}
function mapDatabaseError(error) {
  if (error?.code === 'P2002')
    return conflict(
      'DUPLICATE_ADMIN_RESOURCE',
      'The administrative resource already exists',
    );
  if (error?.code === 'P2003')
    return conflict(
      'ADMIN_RESOURCE_IN_USE',
      'The administrative resource is in use',
    );
  return error;
}

export function createAdminService(prisma) {
  return {
    async listOrganizations(query) {
      const where = query.search
        ? { name: { contains: query.search, mode: 'insensitive' } }
        : {};
      const [rows, total] = await prisma.$transaction([
        prisma.organization.findMany({
          where,
          include: organizationInclude,
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
          ...pagination(query),
        }),
        prisma.organization.count({ where }),
      ]);
      return { data: rows.map(organizationDto), meta: meta(query, total) };
    },
    async getOrganization(id) {
      const row = await prisma.organization.findUnique({
        where: { id },
        include: {
          ...organizationInclude,
          memberships: {
            include: {
              staffUser: {
                select: {
                  id: true,
                  displayName: true,
                  usernameNormalized: true,
                  isActive: true,
                },
              },
            },
            orderBy: { createdAt: 'asc' },
          },
          auditEvents: {
            include: { actor: { select: { id: true, displayName: true } } },
            orderBy: { createdAt: 'desc' },
            take: 25,
          },
        },
      });
      if (!row) throw notFound('Organization not found');
      return {
        ...organizationDto(row),
        memberships: row.memberships.map((item) => ({
          id: item.id,
          role: item.role,
          isActive: item.isActive,
          staff: {
            id: item.staffUser.id,
            username: item.staffUser.usernameNormalized,
            displayName: item.staffUser.displayName,
            isActive: item.staffUser.isActive,
          },
        })),
        auditEvents: row.auditEvents.map(auditDto),
      };
    },
    async createOrganization(input, actor) {
      try {
        const row = await prisma.$transaction(async (tx) => {
          const organization = await tx.organization.create({
            data: { name: input.name },
            include: organizationInclude,
          });
          await tx.administrativeAuditLog.create({
            data: {
              actorStaffId: actor.staffUserId,
              action: 'organization_created',
              targetType: 'organization',
              targetId: organization.id,
              organizationId: organization.id,
              metadata: {
                after: {
                  name: organization.name,
                  isActive: organization.isActive,
                },
              },
            },
          });
          return organization;
        });
        return organizationDto(row);
      } catch (error) {
        throw mapDatabaseError(error);
      }
    },
    async updateOrganization(id, input, actor) {
      return prisma.$transaction(async (tx) => {
        const current = await tx.organization.findUnique({ where: { id } });
        if (!current) throw notFound('Organization not found');
        const updated = await tx.organization.update({
          where: { id },
          data: { name: input.name },
          include: organizationInclude,
        });
        await tx.administrativeAuditLog.create({
          data: {
            actorStaffId: actor.staffUserId,
            action: 'organization_updated',
            targetType: 'organization',
            targetId: id,
            organizationId: id,
            metadata: safeMetadata(
              { name: current.name },
              { name: updated.name },
            ),
          },
        });
        return organizationDto(updated);
      });
    },
    async setOrganizationActive(id, active, actor) {
      return prisma.$transaction(async (tx) => {
        const current = await tx.organization.findUnique({ where: { id } });
        if (!current) throw notFound('Organization not found');
        const updated = await tx.organization.update({
          where: { id },
          data: { isActive: active },
          include: organizationInclude,
        });
        if (!active)
          await tx.staffSession.updateMany({
            where: {
              revokedAt: null,
              staffUser: {
                memberships: { some: { organizationId: id, isActive: true } },
              },
            },
            data: { revokedAt: new Date() },
          });
        await tx.administrativeAuditLog.create({
          data: {
            actorStaffId: actor.staffUserId,
            action: 'organization_activation_changed',
            targetType: 'organization',
            targetId: id,
            organizationId: id,
            metadata: safeMetadata(
              { isActive: current.isActive },
              { isActive: active },
            ),
          },
        });
        return organizationDto(updated);
      });
    },
    async listStaff(query) {
      const where = query.search
        ? {
            OR: [
              { usernameNormalized: { contains: query.search.toLowerCase() } },
              { displayName: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {};
      const [rows, total] = await prisma.$transaction([
        prisma.staffUser.findMany({
          where,
          select: staffSelect,
          orderBy: [{ displayName: 'asc' }, { id: 'asc' }],
          ...pagination(query),
        }),
        prisma.staffUser.count({ where }),
      ]);
      return { data: rows.map(staffDto), meta: meta(query, total) };
    },
    async getStaff(id) {
      const row = await prisma.staffUser.findUnique({
        where: { id },
        select: {
          ...staffSelect,
          administrativeAuditEvents: {
            include: { actor: { select: { id: true, displayName: true } } },
            orderBy: { createdAt: 'desc' },
            take: 25,
          },
        },
      });
      if (!row) throw notFound('Staff user not found');
      return {
        ...staffDto(row),
        auditEvents: row.administrativeAuditEvents.map(auditDto),
      };
    },
    async createStaff(input, actor) {
      const ids = input.memberships.map((item) => item.organizationId);
      if (new Set(ids).size !== ids.length)
        throw new ApiError(
          400,
          'DUPLICATE_MEMBERSHIP',
          'Duplicate organization membership',
        );
      const passwordHash = await hashStaffPassword(input.password);
      try {
        return await prisma.$transaction(async (tx) => {
          if (ids.length) {
            const count = await tx.organization.count({
              where: { id: { in: ids } },
            });
            if (count !== ids.length)
              throw new ApiError(
                400,
                'INVALID_ORGANIZATION',
                'One or more organizations do not exist',
              );
          }
          const user = await tx.staffUser.create({
            data: {
              usernameNormalized: input.username.toLowerCase(),
              displayName: input.displayName,
              passwordHash,
              memberships: {
                create: input.memberships.map((item) => ({
                  organizationId: item.organizationId,
                  role: item.role,
                })),
              },
            },
            select: staffSelect,
          });
          await tx.administrativeAuditLog.create({
            data: {
              actorStaffId: actor.staffUserId,
              action: 'staff_created',
              targetType: 'staff_user',
              targetId: user.id,
              metadata: {
                after: {
                  username: user.usernameNormalized,
                  displayName: user.displayName,
                  isActive: true,
                  membershipCount: user.memberships.length,
                },
              },
            },
          });
          return staffDto(user);
        });
      } catch (error) {
        throw mapDatabaseError(error);
      }
    },
    async setStaffActive(id, active, actor) {
      if (id === actor.staffUserId && !active)
        throw new ApiError(
          400,
          'SELF_DEACTIVATION_FORBIDDEN',
          'You cannot deactivate your own account',
        );
      return prisma.$transaction(async (tx) => {
        const current = await tx.staffUser.findUnique({
          where: { id },
          select: { id: true, isActive: true, isPlatformAdmin: true },
        });
        if (!current) throw notFound('Staff user not found');
        const updated = await tx.staffUser.update({
          where: { id },
          data: { isActive: active },
          select: staffSelect,
        });
        if (!active)
          await tx.staffSession.updateMany({
            where: { staffUserId: id, revokedAt: null },
            data: { revokedAt: new Date() },
          });
        await tx.administrativeAuditLog.create({
          data: {
            actorStaffId: actor.staffUserId,
            action: 'staff_activation_changed',
            targetType: 'staff_user',
            targetId: id,
            metadata: safeMetadata(
              { isActive: current.isActive },
              { isActive: active },
            ),
          },
        });
        return staffDto(updated);
      });
    },
    async revokeSessions(id, actor) {
      const exists = await prisma.staffUser.findUnique({
        where: { id },
        select: { id: true },
      });
      if (!exists) throw notFound('Staff user not found');
      return prisma.$transaction(async (tx) => {
        const result = await tx.staffSession.updateMany({
          where: { staffUserId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        await tx.administrativeAuditLog.create({
          data: {
            actorStaffId: actor.staffUserId,
            action: 'sessions_revoked',
            targetType: 'staff_user',
            targetId: id,
            metadata: { revokedCount: result.count },
          },
        });
        return { revokedCount: result.count };
      });
    },
    async createMembership(staffId, input, actor) {
      try {
        return await prisma.$transaction(async (tx) => {
          const [staff, organization] = await Promise.all([
            tx.staffUser.findUnique({
              where: { id: staffId },
              select: { id: true },
            }),
            tx.organization.findUnique({
              where: { id: input.organizationId },
              select: { id: true },
            }),
          ]);
          if (!staff) throw notFound('Staff user not found');
          if (!organization) throw notFound('Organization not found');
          const membership = await tx.staffMembership.create({
            data: {
              staffUserId: staffId,
              organizationId: input.organizationId,
              role: input.role,
            },
            include: {
              organization: {
                select: { id: true, name: true, isActive: true },
              },
            },
          });
          await tx.administrativeAuditLog.create({
            data: {
              actorStaffId: actor.staffUserId,
              action: 'membership_created',
              targetType: 'staff_membership',
              targetId: membership.id,
              membershipId: membership.id,
              organizationId: input.organizationId,
              metadata: {
                after: {
                  staffUserId: staffId,
                  role: input.role,
                  isActive: true,
                },
              },
            },
          });
          return staffDto(
            await tx.staffUser.findUnique({
              where: { id: staffId },
              select: staffSelect,
            }),
          );
        });
      } catch (error) {
        throw mapDatabaseError(error);
      }
    },
    async updateMembership(staffId, membershipId, input, actor) {
      return prisma.$transaction(async (tx) => {
        const current = await tx.staffMembership.findFirst({
          where: { id: membershipId, staffUserId: staffId },
        });
        if (!current) throw notFound('Membership not found');
        const updated = await tx.staffMembership.update({
          where: { id: membershipId },
          data: {
            ...(input.role ? { role: input.role } : {}),
            ...(input.active !== undefined ? { isActive: input.active } : {}),
          },
        });
        await tx.staffSession.updateMany({
          where: { staffUserId: staffId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        await tx.administrativeAuditLog.create({
          data: {
            actorStaffId: actor.staffUserId,
            action: 'membership_updated',
            targetType: 'staff_membership',
            targetId: membershipId,
            membershipId,
            organizationId: current.organizationId,
            metadata: safeMetadata(
              { role: current.role, isActive: current.isActive },
              { role: updated.role, isActive: updated.isActive },
            ),
          },
        });
        return staffDto(
          await tx.staffUser.findUnique({
            where: { id: staffId },
            select: staffSelect,
          }),
        );
      });
    },
    async deactivateMembership(staffId, membershipId, actor) {
      return prisma.$transaction(async (tx) => {
        const current = await tx.staffMembership.findFirst({
          where: { id: membershipId, staffUserId: staffId },
        });
        if (!current) throw notFound('Membership not found');
        await tx.staffMembership.update({
          where: { id: membershipId },
          data: { isActive: false },
        });
        await tx.staffSession.updateMany({
          where: { staffUserId: staffId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        await tx.administrativeAuditLog.create({
          data: {
            actorStaffId: actor.staffUserId,
            action: 'membership_deactivated',
            targetType: 'staff_membership',
            targetId: membershipId,
            membershipId,
            organizationId: current.organizationId,
            metadata: safeMetadata(
              { isActive: current.isActive },
              { isActive: false },
            ),
          },
        });
        return { deactivated: true };
      });
    },
  };
}
