import { ApiError, conflict, notFound } from '../../lib/api-error.js';
import { toRequestDetailDto, toRequestListDto } from './requests.dto.js';

const transitions = {
  new: new Set(['in_review', 'rejected', 'cancelled']),
  in_review: new Set(['delivered', 'rejected', 'cancelled']),
  delivered: new Set(),
  rejected: new Set(),
  cancelled: new Set(),
};

export function unresolvedStaffPolicy() {
  throw new ApiError(
    503,
    'AUTHORIZATION_POLICY_UNCONFIGURED',
    'Staff authorization policy is not configured',
  );
}

async function requireStaffRecord(repository, staffUserId) {
  const staff = await repository.findActiveStaff(staffUserId);
  if (!staff) {
    throw new ApiError(403, 'STAFF_NOT_ACTIVE', 'Active staff access required');
  }
}

function requireRequest(request) {
  if (!request) throw notFound('Assistance request not found');
}

export function createRequestsService(
  repository,
  { authorize = unresolvedStaffPolicy, canReassign = () => false } = {},
) {
  async function changeStatus({ id, nextStatus, reason, actor }) {
    await authorize({ operation: `request.status.${nextStatus}`, actor });
    return repository.transaction(async (transaction) => {
      await requireStaffRecord(transaction, actor.staffUserId);
      const current = await transaction.findMutationState(id);
      requireRequest(current);
      if (!transitions[current.status].has(nextStatus)) {
        throw conflict(
          'INVALID_STATUS_TRANSITION',
          `Cannot transition request from ${current.status} to ${nextStatus}`,
        );
      }
      if (['rejected', 'cancelled'].includes(nextStatus) && !reason) {
        throw new ApiError(
          400,
          'REASON_REQUIRED',
          'A reason is required for this status',
        );
      }
      const updated = await transaction.updateStatusIfCurrent(
        id,
        current.status,
        nextStatus,
      );
      if (updated.count !== 1) {
        throw conflict(
          'CONCURRENT_REQUEST_CHANGE',
          'Request changed concurrently; reload and retry',
        );
      }
      await transaction.createStatusHistory({
        requestId: id,
        fromStatus: current.status,
        toStatus: nextStatus,
        changedByStaffId: actor.staffUserId,
        actorType: 'staff',
        reason: reason ?? null,
      });
      return { id, status: nextStatus };
    });
  }

  return {
    async list(filters) {
      const { rows, total } = await repository.list(filters);
      return {
        data: rows.map(toRequestListDto),
        meta: {
          page: filters.page,
          pageSize: filters.pageSize,
          total,
          totalPages: Math.ceil(total / filters.pageSize),
        },
      };
    },

    async get(id) {
      const request = await repository.findById(id);
      if (!request) throw notFound('Assistance request not found');
      return toRequestDetailDto(request);
    },

    changeStatus,

    reject({ id, reason, actor }) {
      return changeStatus({ id, nextStatus: 'rejected', reason, actor });
    },

    cancel({ id, reason, actor }) {
      return changeStatus({ id, nextStatus: 'cancelled', reason, actor });
    },

    reopen() {
      throw new ApiError(
        503,
        'REOPEN_POLICY_UNRESOLVED',
        'Reopening target state and permission policy require approval',
      );
    },

    async reassign({ id, centerId, reason, actor }) {
      await authorize({ operation: 'request.reassign', actor });
      return repository.transaction(async (transaction) => {
        await requireStaffRecord(transaction, actor.staffUserId);
        const current = await transaction.findMutationState(id);
        requireRequest(current);
        if (!(await canReassign({ actor, currentStatus: current.status }))) {
          throw new ApiError(
            503,
            'REASSIGNMENT_POLICY_UNRESOLVED',
            'Eligible request states for reassignment require approval',
          );
        }
        if (current.centerId === centerId) {
          throw conflict(
            'SAME_CENTER_ASSIGNMENT',
            'New center must differ from the current center',
          );
        }
        const center = await transaction.findEligibleCenter(centerId);
        if (!center) {
          throw conflict(
            'CENTER_NOT_ELIGIBLE',
            'Center must be an active aid center',
          );
        }
        const updated = await transaction.updateCenterIfCurrent(
          id,
          current.centerId,
          centerId,
        );
        if (updated.count !== 1) {
          throw conflict(
            'CONCURRENT_REQUEST_CHANGE',
            'Request changed concurrently; reload and retry',
          );
        }
        await transaction.createAssignmentHistory({
          requestId: id,
          previousCenterId: current.centerId,
          newCenterId: centerId,
          staffUserId: actor.staffUserId,
          reason,
        });
        return { id, centerId };
      });
    },

    async overridePriority({ id, score, reason, actor }) {
      await authorize({ operation: 'request.priority.override', actor });
      return repository.transaction(async (transaction) => {
        await requireStaffRecord(transaction, actor.staffUserId);
        const current = await transaction.findMutationState(id);
        requireRequest(current);
        const previousScore =
          current.priorityOverrides[0]?.newScore ?? current.aiPriorityScore;
        if (previousScore === null) {
          throw conflict(
            'PRIORITY_NOT_AVAILABLE',
            'Request has no previous priority score',
          );
        }
        await transaction.createPriorityOverride({
          requestId: id,
          staffUserId: actor.staffUserId,
          previousScore,
          newScore: score,
          reason,
        });
        return { id, priority: { score, source: 'staff_override' } };
      });
    },
  };
}
