import { ApiError, conflict, notFound } from '../../lib/api-error.js';
import { canChangeCenterStatus } from './center-status.policy.js';
import {
  centerOwnershipHistoryDto,
  centerOwnershipListDto,
  centerStatusHistoryDto,
} from './center-ownership.dto.js';

// Approved center lifecycle (docs/database/business-rules.md). Every state
// may move to any other state except `permanently_unavailable`, which is
// terminal outside a separately authorized data-correction operation.
// Same response whether the center belongs to another organization or does
// not exist, so ownership is never revealed to unauthorized staff.
const forbiddenCenterStatus = () =>
  new ApiError(
    403,
    'CENTER_STATUS_FORBIDDEN',
    'You are not allowed to change the status of this center',
  );

export function isSerializationConflict(error) {
  return (
    error?.code === 'P2034' ||
    error?.originalCode === '40001' ||
    error?.cause?.originalCode === '40001' ||
    error?.kind === 'TransactionWriteConflict' ||
    error?.cause?.kind === 'TransactionWriteConflict'
  );
}

const statusHistorySelect = {
  select: {
    id: true,
    fromStatus: true,
    toStatus: true,
    statusNote: true,
    actorType: true,
    createdAt: true,
    changedByStaff: { select: { id: true, displayName: true } },
  },
  orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  take: 25,
};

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
        statusHistory: statusHistorySelect,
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
    // Read scope: platform administrators, or active members of the
    // organization that explicitly owns the center (organization_id).
    async statusDetail(centerId, actor) {
      const center = await prisma.center.findUnique({
        where: { id: centerId },
        select: {
          id: true,
          name: true,
          centerType: true,
          governorate: true,
          city: true,
          operationalStatus: true,
          statusNote: true,
          statusUpdatedAt: true,
          organizationId: true,
          statusHistory: statusHistorySelect,
        },
      });
      const visible =
        center &&
        (actor.platformAdmin ||
          (center.organizationId &&
            (actor.organizationIds ?? []).includes(center.organizationId)));
      if (!visible) throw notFound('Center not found');
      return {
        id: center.id,
        name: center.name,
        type: center.centerType,
        governorate: center.governorate,
        city: center.city,
        operationalStatus: center.operationalStatus,
        statusNote: center.statusNote,
        statusUpdatedAt: center.statusUpdatedAt.toISOString(),
        canChangeStatus: canChangeCenterStatus(actor, center),
        statusHistory: center.statusHistory.map(centerStatusHistoryDto),
      };
    },
    // Approved policy: platform_admin any center; ngo_admin only centers
    // explicitly owned by their organization; a reason is always required.
    // Authorization, transition rules, the center update, immutable history
    // and the audit event all happen in one serializable transaction.
    async changeStatus({ centerId, status, expectedStatus, reason, actor }) {
      const statusNote = reason.trim();
      const concurrentChange = () =>
        conflict(
          'CONCURRENT_CENTER_STATUS_CHANGE',
          'Center status changed concurrently; reload and retry',
        );
      // Serializable transactions may abort on unrelated concurrent activity.
      // Retrying is safe because `expectedStatus` rejects stale decisions.
      for (let attempt = 1; ; attempt += 1) {
        try {
          await prisma.$transaction(
            async (tx) => {
              const current = await tx.center.findUnique({
                where: { id: centerId },
                select: {
                  id: true,
                  operationalStatus: true,
                  organizationId: true,
                },
              });
              if (!current) {
                if (actor.platformAdmin) throw notFound('Center not found');
                throw forbiddenCenterStatus();
              }
              if (!canChangeCenterStatus(actor, current))
                throw forbiddenCenterStatus();
              // Checked after authorization so unauthorized callers learn
              // nothing about the center's state.
              if (
                expectedStatus &&
                current.operationalStatus !== expectedStatus
              )
                throw concurrentChange();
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
              // Ownership is part of the precondition: a concurrent ownership
              // change must not let a former owner's admin act on the center.
              const updated = await tx.center.updateMany({
                where: {
                  id: centerId,
                  operationalStatus: current.operationalStatus,
                  organizationId: current.organizationId,
                },
                data: {
                  operationalStatus: status,
                  statusNote,
                  statusUpdatedAt: new Date(),
                },
              });
              if (updated.count !== 1) throw concurrentChange();
              const history = await tx.centerStatusHistory.create({
                data: {
                  centerId,
                  fromStatus: current.operationalStatus,
                  toStatus: status,
                  statusNote,
                  changedByStaffId: actor.staffUserId,
                  actorType: 'staff',
                },
              });
              await tx.administrativeAuditLog.create({
                data: {
                  actorStaffId: actor.staffUserId,
                  action: 'center_status_changed',
                  targetType: 'center',
                  targetId: centerId,
                  organizationId: current.organizationId,
                  metadata: {
                    historyId: history.id,
                    fromStatus: current.operationalStatus,
                    toStatus: status,
                    reason: statusNote,
                  },
                },
              });
            },
            { isolationLevel: 'Serializable' },
          );
          return;
        } catch (error) {
          if (!isSerializationConflict(error)) throw error;
          if (attempt >= 3) throw concurrentChange();
        }
      }
    },
  };
}
