import { conflict, notFound } from '../../lib/api-error.js';
import {
  centerOwnershipHistoryDto,
  centerOwnershipListDto,
} from './center-ownership.dto.js';

const centerSelect = {
  id: true,
  name: true,
  centerType: true,
  governorate: true,
  city: true,
  operationalStatus: true,
  organizationId: true,
  organization: { select: { id: true, name: true, isActive: true } },
};
function listWhere(filters) {
  const where = {};
  if (filters.search)
    where.OR = [
      { name: { contains: filters.search, mode: 'insensitive' } },
      { city: { contains: filters.search, mode: 'insensitive' } },
    ];
  if (filters.organizationId) where.organizationId = filters.organizationId;
  if (filters.unassigned !== undefined)
    where.organizationId = filters.unassigned ? null : { not: null };
  if (filters.type) where.centerType = filters.type;
  return where;
}
export function createCenterOwnershipService(prisma) {
  async function get(id) {
    const center = await prisma.center.findUnique({
      where: { id },
      select: {
        ...centerSelect,
        ownershipHistory: {
          select: {
            id: true,
            reason: true,
            createdAt: true,
            previousOrganization: {
              select: { id: true, name: true, isActive: true },
            },
            newOrganization: {
              select: { id: true, name: true, isActive: true },
            },
            changedByStaff: { select: { id: true, displayName: true } },
          },
          orderBy: { createdAt: 'desc' },
        },
      },
    });
    if (!center) throw notFound('Center not found');
    return {
      ...centerOwnershipListDto(center),
      history: center.ownershipHistory.map(centerOwnershipHistoryDto),
    };
  }
  return {
    async list(filters) {
      const where = listWhere(filters);
      const skip = (filters.page - 1) * filters.pageSize;
      const [rows, total] = await prisma.$transaction([
        prisma.center.findMany({
          where,
          select: centerSelect,
          orderBy: [
            { governorate: 'asc' },
            { city: 'asc' },
            { name: 'asc' },
            { id: 'asc' },
          ],
          skip,
          take: filters.pageSize,
        }),
        prisma.center.count({ where }),
      ]);
      return {
        data: rows.map(centerOwnershipListDto),
        meta: {
          page: filters.page,
          pageSize: filters.pageSize,
          total,
          totalPages: Math.ceil(total / filters.pageSize),
        },
      };
    },
    get,
    async change({ centerId, organizationId, reason, actor }) {
      await prisma.$transaction(
        async (tx) => {
          const current = await tx.center.findUnique({
            where: { id: centerId },
            select: { id: true, organizationId: true },
          });
          if (!current) throw notFound('Center not found');
          if (organizationId) {
            const organization = await tx.organization.findUnique({
              where: { id: organizationId },
              select: { id: true },
            });
            if (!organization) throw notFound('Organization not found');
          }
          if (current.organizationId === organizationId)
            throw conflict(
              'CENTER_OWNERSHIP_UNCHANGED',
              'Center already has the requested ownership',
            );
          const updated = await tx.center.updateMany({
            where: { id: centerId, organizationId: current.organizationId },
            data: { organizationId },
          });
          if (updated.count !== 1)
            throw conflict(
              'CONCURRENT_CENTER_OWNERSHIP_CHANGE',
              'Center ownership changed concurrently; reload and retry',
            );
          const history = await tx.centerOwnershipHistory.create({
            data: {
              centerId,
              previousOrganizationId: current.organizationId,
              newOrganizationId: organizationId,
              changedByStaffId: actor.staffUserId,
              reason,
            },
          });
          await tx.administrativeAuditLog.create({
            data: {
              actorStaffId: actor.staffUserId,
              action: 'center_ownership_changed',
              targetType: 'center',
              targetId: centerId,
              organizationId: organizationId ?? current.organizationId,
              metadata: {
                historyId: history.id,
                previousOrganizationId: current.organizationId,
                newOrganizationId: organizationId,
                reason,
              },
            },
          });
        },
        { isolationLevel: 'Serializable' },
      );
      return get(centerId);
    },
  };
}
