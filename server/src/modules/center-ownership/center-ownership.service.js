import { conflict, notFound } from '../../lib/api-error.js';
import {
  centerOwnershipHistoryDto,
  centerOwnershipListDto,
  centerStatusHistoryDto,
} from './center-ownership.dto.js';

// Approved center lifecycle (docs/database/business-rules.md). Every state
// may move to any other state except `permanently_unavailable`, which is
// terminal outside a separately authorized data-correction operation.
export function isAllowedCenterTransition(from, to) {
  if (from === to) return false;
  return from !== 'permanently_unavailable';
}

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
  if (filters.status) where.operationalStatus = filters.status;
  return where;
}
export function createCenterOwnershipService(prisma) {
  async function get(id) {
    const center = await prisma.center.findUnique({
      where: { id },
      select: {
        ...centerSelect,
        statusNote: true,
        statusUpdatedAt: true,
        statusHistory: {
          select: {
            id: true,
            fromStatus: true,
            toStatus: true,
            statusNote: true,
            actorType: true,
            createdAt: true,
            changedByStaff: { select: { id: true, displayName: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 25,
        },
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
      statusNote: center.statusNote,
      statusUpdatedAt: center.statusUpdatedAt.toISOString(),
      history: center.ownershipHistory.map(centerOwnershipHistoryDto),
      statusHistory: center.statusHistory.map(centerStatusHistoryDto),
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
    async changeStatus({ centerId, status, note, actor }) {
      const statusNote = note?.trim() || null;
      await prisma.$transaction(
        async (tx) => {
          const current = await tx.center.findUnique({
            where: { id: centerId },
            select: { id: true, operationalStatus: true },
          });
          if (!current) throw notFound('Center not found');
          if (current.operationalStatus === status)
            throw conflict(
              'CENTER_STATUS_UNCHANGED',
              'Center already has the requested status',
            );
          if (!isAllowedCenterTransition(current.operationalStatus, status))
            throw conflict(
              'CENTER_STATUS_TRANSITION_NOT_ALLOWED',
              'This center status transition is not allowed',
            );
          const updated = await tx.center.updateMany({
            where: {
              id: centerId,
              operationalStatus: current.operationalStatus,
            },
            data: {
              operationalStatus: status,
              statusNote,
              statusUpdatedAt: new Date(),
            },
          });
          if (updated.count !== 1)
            throw conflict(
              'CONCURRENT_CENTER_STATUS_CHANGE',
              'Center status changed concurrently; reload and retry',
            );
          await tx.centerStatusHistory.create({
            data: {
              centerId,
              fromStatus: current.operationalStatus,
              toStatus: status,
              statusNote,
              changedByStaffId: actor.staffUserId,
              actorType: 'staff',
            },
          });
        },
        { isolationLevel: 'Serializable' },
      );
      return get(centerId);
    },
  };
}
