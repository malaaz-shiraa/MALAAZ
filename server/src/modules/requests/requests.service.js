import { createHmac, timingSafeEqual } from 'node:crypto';

import { ApiError, conflict, notFound } from '../../lib/api-error.js';
import { toDecimalString } from '../../lib/money.js';
import {
  isSerializationFailure,
  isUniqueViolationOn,
} from '../../lib/prisma-errors.js';
import { normalizeTrackingCode } from '../../security/tracking-code.js';
import { getTrackingHmacKeyV1 } from '../../security/tracking-keys.js';
import { createDefaultAiService } from '../ai/index.js';
import { reasonIndicators } from '../ai/priority-formula.js';
import { createRepositoryAssignmentLocationsAdapter } from '../assignment-locations/assignment-locations.service.js';
import { isCenterCompatibleWithNeed } from '../centers/center-eligibility.js';
import { createDefaultIdempotencyService } from '../idempotency/index.js';
import { toRequestDetailDto, toRequestListDto } from './requests.dto.js';
import {
  authorizeRequestOperation,
  requestCapabilities,
} from './requests.policy.js';

const transitions = {
  new: new Set(['in_review', 'rejected', 'cancelled']),
  in_review: new Set(['delivered', 'rejected', 'cancelled']),
  delivered: new Set(),
  rejected: new Set(),
  cancelled: new Set(),
};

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
  {
    authorize = authorizeRequestOperation,
    assignmentLocationsService = createRepositoryAssignmentLocationsAdapter(
      repository,
    ),
    aiService = createDefaultAiService(),
    idempotencyService = createDefaultIdempotencyService(),
    trackingKeyProvider = getTrackingHmacKeyV1,
    // "long" (default, MZ-XXXX-XXXX-XXXX) or "short" (MZ-XXXX, demo only).
    trackingCodeFormat = 'long',
  } = {},
) {
  async function changeStatus({ id, nextStatus, reason, amountSpent, actor }) {
    // The expense is part of delivering, and only of delivering (checked
    // here too, not only by the route schema).
    if ((nextStatus === 'delivered') !== (amountSpent !== undefined)) {
      throw new ApiError(
        400,
        'AMOUNT_SPENT_REQUIRED',
        nextStatus === 'delivered'
          ? 'amount_spent is required when delivering a request'
          : 'amount_spent is only accepted when delivering a request',
      );
    }
    const spent =
      nextStatus === 'delivered' ? toDecimalString(amountSpent) : null;
    return repository.transaction(async (transaction) => {
      await requireStaffRecord(transaction, actor.staffUserId);
      const current = await transaction.findMutationState(id, actor);
      requireRequest(current);
      const operation = {
        in_review: 'request.accept',
        delivered: 'request.deliver',
        rejected: 'request.reject',
        cancelled: 'request.cancel',
      }[nextStatus];
      const effectiveOrganizationId =
        current.assignedOrganizationId ?? current.center?.organizationId;
      await authorize({
        operation,
        actor,
        organizationId: effectiveOrganizationId,
      });
      if (!transitions[current.status].has(nextStatus)) {
        throw conflict(
          'INVALID_STATUS_TRANSITION',
          `Cannot transition request from ${current.status} to ${nextStatus}`,
        );
      }
      // A pending-triage request is routed to a verified center (reassign)
      // before anyone accepts or delivers it (also a database CHECK).
      if (
        current.centerId === null &&
        ['in_review', 'delivered'].includes(nextStatus)
      ) {
        throw conflict(
          'CENTER_ASSIGNMENT_REQUIRED',
          'Assign the request to an aid center before accepting it',
        );
      }
      if (['rejected', 'cancelled'].includes(nextStatus) && !reason) {
        throw new ApiError(
          400,
          'REASON_REQUIRED',
          'A reason is required for this status',
        );
      }
      // Status, expense and history commit together (one serializable
      // transaction); the conditional update also stops a second delivery.
      const updated = await transaction.updateStatusIfCurrent(
        id,
        current.status,
        nextStatus,
        { amountSpent: spent },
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
        amountSpent: spent,
      });
      return {
        id,
        status: nextStatus,
        amountSpent: spent === null ? null : Number(spent),
      };
    });
  }

  // A replay returns exactly the code issued the first time: for a short
  // code, the candidate whose digest matches the stored one.
  function replayedCode(replay) {
    const stored = replay.request;
    if (stored?.trackingCodeVersion !== 3) return replay.trackingCode;
    const { key } = trackingKeyProvider(stored.trackingHmacKeyVersion);
    const match = replay.shortTrackingCodes.find((code) => {
      const digest = createHmac('sha256', key)
        .update(normalizeTrackingCode(code), 'utf8')
        .digest();
      return (
        digest.length === stored.trackingCodeDigest.length &&
        timingSafeEqual(digest, stored.trackingCodeDigest)
      );
    });
    if (!match)
      throw conflict(
        'IDEMPOTENCY_RECORD_UNAVAILABLE',
        'This submission can no longer be retried',
      );
    return match;
  }

  return {
    async submitPublic({ centerId, text, idempotencyKey }) {
      const prepared = idempotencyService.prepare({
        rawKey: idempotencyKey,
        centerId,
        text,
      });
      const { key, keyVersion } = trackingKeyProvider();
      const digestOf = (code) =>
        createHmac('sha256', key)
          .update(normalizeTrackingCode(code), 'utf8')
          .digest();
      const shortCodes = trackingCodeFormat === 'short';
      const trackingCodeDigest = digestOf(prepared.trackingCode);
      let issuedCode = prepared.trackingCode;
      // Assess once, outside the serializable transaction: a remote model
      // must not hold database locks during its network round trip, nor be
      // called again on each serialization retry.
      // A replayed submission (same idempotency key) never calls the AI.
      // With the Prisma repository the check and the assessment happen before
      // the transaction; otherwise the assessment is made lazily inside it,
      // after the replay check, and reused across retries.
      let assessment = null;
      if (typeof repository.findIdempotencyRecord === 'function') {
        const alreadyStored = await repository.findIdempotencyRecord(
          prepared.keyDigest,
        );
        if (!alreadyStored) assessment = await aiService.assessRequest(text);
      }

      for (let attempt = 0; attempt < 4; attempt += 1) {
        try {
          const result = await repository.transaction(async (transaction) => {
            const existing = await transaction.findIdempotencyRecord(
              prepared.keyDigest,
            );
            if (existing) return { replayed: true, record: existing };

            let digest = trackingCodeDigest;
            let codeVersion = 2;
            if (shortCodes) {
              // The first short candidate not already in use; a request is
              // never overwritten (and the digest stays unique in the
              // database). Bounded: the space is small by design.
              digest = null;
              for (const code of prepared.shortTrackingCodes) {
                const candidate = digestOf(code);
                if (
                  !(await transaction.findRequestByTrackingDigest(candidate))
                ) {
                  digest = candidate;
                  issuedCode = code;
                  break;
                }
              }
              if (!digest)
                throw new ApiError(
                  503,
                  'TRACKING_CODE_UNAVAILABLE',
                  'No short tracking code is available; please retry',
                );
              codeVersion = 3;
            } else if (await transaction.findRequestByTrackingDigest(digest)) {
              throw conflict(
                'IDEMPOTENCY_RECORD_UNAVAILABLE',
                'This submission can no longer be retried',
              );
            }
            // No center: pending triage (disclosed to the citizen). A named
            // center must be a verified, active, category-compatible center.
            // Organization affiliation is optional at submission time.
            let selectedCenter = null;
            if (centerId !== null) {
              selectedCenter = await assignmentLocationsService.findById(
                centerId,
                transaction,
              );
              if (
                !selectedCenter ||
                selectedCenter.isDemonstration === true ||
                (selectedCenter.verificationStatus !== undefined &&
                  selectedCenter.verificationStatus !== 'verified') ||
                (selectedCenter.operationalStatus !== undefined &&
                  selectedCenter.operationalStatus !== 'active')
              ) {
                throw conflict(
                  'CENTER_NOT_ELIGIBLE',
                  'Location is not available for assignment',
                );
              }
            }
            assessment ??= await aiService.assessRequest(text);
            if (
              selectedCenter &&
              selectedCenter.centerType !== undefined &&
              Array.isArray(selectedCenter.supportedNeedTypes) &&
              assessment?.classification?.needType &&
              !isCenterCompatibleWithNeed(
                selectedCenter,
                assessment.classification.needType,
              )
            ) {
              throw conflict(
                'CENTER_CATEGORY_INCOMPATIBLE',
                'Selected center does not support this assistance category',
              );
            }
            const assignedOrganizationId =
              selectedCenter?.organizationId ?? null;
            const request = await transaction.createPublicRequest({
              centerId,
              ...(assignedOrganizationId === null
                ? {}
                : { assignedOrganizationId }),
              trackingCodeDigest: digest,
              trackingCodeVersion: codeVersion,
              trackingHmacKeyVersion: keyVersion,
              requestText: text,
              sourceGovernorate: null,
              status: 'new',
              aiNeedType: assessment.classification.needType,
              aiPeopleCount: assessment.classification.peopleCount,
              aiPriorityScore: assessment.priority.priorityScore,
              aiPriorityReason: assessment.priority.priorityReason,
            });
            await transaction.createStatusHistory({
              requestId: request.id,
              fromStatus: null,
              toStatus: 'new',
              changedByStaffId: null,
              actorType: 'system',
              reason: null,
            });
            if (
              assignedOrganizationId !== null &&
              typeof transaction.createOrganizationAssignmentHistory ===
                'function'
            ) {
              await transaction.createOrganizationAssignmentHistory({
                requestId: request.id,
                previousOrganizationId: null,
                newOrganizationId: assignedOrganizationId,
                changedByStaffId: null,
                actorType: 'system',
                reason: 'Assigned from center organization affiliation',
              });
            }
            await transaction.createAiAssessments([
              {
                requestId: request.id,
                assessmentKind: 'classification',
                provider: assessment.classification.provider,
                providerVersion: assessment.classification.providerVersion,
                providerMode: assessment.classification.providerMode,
                needType: assessment.classification.needType,
                peopleCount: assessment.classification.peopleCount,
                priorityScore: null,
                priorityReason: null,
                inputFingerprint: null,
              },
              {
                requestId: request.id,
                assessmentKind: 'priority',
                provider: assessment.priority.provider,
                providerVersion: assessment.priority.providerVersion,
                providerMode: assessment.priority.providerMode,
                needType: null,
                peopleCount: null,
                priorityScore: assessment.priority.priorityScore,
                priorityReason: assessment.priority.priorityReason,
                inputFingerprint: null,
              },
            ]);
            await transaction.createIdempotencyRecord({
              keyDigest: prepared.keyDigest,
              keyVersion: prepared.keyVersion,
              payloadFingerprint: prepared.payloadFingerprint,
              trackingDerivationKeyVersion:
                prepared.trackingDerivationKeyVersion,
              requestId: request.id,
              expiresAt: prepared.expiresAt,
            });
            return { replayed: false, request };
          });

          if (result.replayed) {
            const replay = idempotencyService.replay(result.record, prepared);
            return {
              replayed: true,
              data: {
                tracking_code: replayedCode(replay),
                status: replay.request.status,
                pending_triage: replay.request.centerId === null,
                created_at: replay.request.createdAt.toISOString(),
                urgent: reasonIndicators(replay.request.aiPriorityReason)
                  .isUrgent,
              },
            };
          }
          return {
            replayed: false,
            data: {
              tracking_code: issuedCode,
              status: result.request.status,
              pending_triage: centerId === null,
              created_at: result.request.createdAt.toISOString(),
              // Advisory only (AI urgency): the citizen is reminded to call
              // the ambulance number. It never changes the workflow. Read from
              // the stored reason, so a replay returns the same answer.
              urgent: reasonIndicators(
                result.request.aiPriorityReason ??
                  assessment?.priority?.priorityReason,
              ).isUrgent,
            },
          };
        } catch (error) {
          const concurrentIdempotencyConflict =
            isSerializationFailure(error) ||
            isUniqueViolationOn(error, 'keydigest') ||
            // Two submissions racing for the same short code: retry, the
            // next transaction sees it taken and picks another candidate.
            (shortCodes && isUniqueViolationOn(error, 'trackingcodedigest'));
          if (!concurrentIdempotencyConflict || attempt === 3) throw error;
        }
      }

      throw new ApiError(
        503,
        'IDEMPOTENCY_CONCURRENCY_FAILED',
        'Unable to complete this submission safely',
      );
    },

    async list(filters, actor) {
      const { rows, total } = await repository.list(filters, actor);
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

    async get(id, actor) {
      const request = await repository.findById(id, actor);
      if (!request) throw notFound('Assistance request not found');
      const effectiveOrgId =
        request.assignedOrganizationId ?? request.center?.organization?.id;
      return {
        ...toRequestDetailDto(request),
        capabilities: requestCapabilities(actor, effectiveOrgId),
      };
    },

    async listEligibleCenters(id, actor) {
      const current = await repository.findMutationState(id, actor);
      requireRequest(current);
      const effectiveOrgId =
        current.assignedOrganizationId ?? current.center?.organizationId;
      await authorize({
        operation: 'request.reassign',
        actor,
        organizationId: effectiveOrgId,
      });
      const organizationId = actor.platformAdmin ? undefined : effectiveOrgId;
      const result = await assignmentLocationsService.list({
        organizationId,
        page: 1,
        pageSize: 500,
      });
      return result.data;
    },

    changeStatus,

    reject({ id, reason, actor }) {
      return changeStatus({ id, nextStatus: 'rejected', reason, actor });
    },

    cancel({ id, reason, actor }) {
      return changeStatus({ id, nextStatus: 'cancelled', reason, actor });
    },

    async reopen({ id, reason, actor }) {
      if (!actor.platformAdmin) {
        throw new ApiError(
          403,
          'REQUEST_OPERATION_FORBIDDEN',
          'Request operation is not permitted',
        );
      }
      return repository.transaction(async (transaction) => {
        await requireStaffRecord(transaction, actor.staffUserId);
        const current = await transaction.findMutationState(id, actor);
        requireRequest(current);
        if (!['delivered', 'rejected', 'cancelled'].includes(current.status)) {
          throw conflict(
            'INVALID_STATUS_TRANSITION',
            'Only a terminal request can be reopened',
          );
        }
        // A request without a center returns to pending triage (new); it
        // cannot be in review before it is routed to a center.
        const reopenedStatus = current.centerId === null ? 'new' : 'in_review';
        // A reopened request is no longer delivered, so its expense is
        // cleared (data schema: amount_spent only while delivered); the
        // delivery's history row keeps the amount.
        const updated = await transaction.updateStatusIfCurrent(
          id,
          current.status,
          reopenedStatus,
          { amountSpent: null },
        );
        if (updated.count !== 1)
          throw conflict(
            'CONCURRENT_REQUEST_CHANGE',
            'Request changed concurrently; reload and retry',
          );
        await transaction.createStatusHistory({
          requestId: id,
          fromStatus: current.status,
          toStatus: reopenedStatus,
          changedByStaffId: actor.staffUserId,
          actorType: 'staff',
          reason,
        });
        return { id, status: reopenedStatus, amountSpent: null };
      });
    },

    async reassign({ id, centerId, reason, actor }) {
      return repository.transaction(async (transaction) => {
        await requireStaffRecord(transaction, actor.staffUserId);
        const current = await transaction.findMutationState(id, actor);
        requireRequest(current);
        const effectiveOrgId =
          current.assignedOrganizationId ?? current.center?.organizationId;
        await authorize({
          operation: 'request.reassign',
          actor,
          organizationId: effectiveOrgId,
        });
        if (!['new', 'in_review'].includes(current.status)) {
          throw conflict(
            'REQUEST_NOT_REASSIGNABLE',
            'Only new or in-review requests can be reassigned',
          );
        }
        if (current.centerId === centerId) {
          throw conflict(
            'SAME_CENTER_ASSIGNMENT',
            'New center must differ from the current center',
          );
        }
        const center = await assignmentLocationsService.findById(
          centerId,
          transaction,
        );
        if (!center) {
          throw conflict(
            'CENTER_NOT_ELIGIBLE',
            'Location is not available for assignment',
          );
        }
        if (!actor.platformAdmin && center.organizationId !== effectiveOrgId) {
          throw new ApiError(
            403,
            'CROSS_ORGANIZATION_REASSIGNMENT',
            'Cross-organization reassignment is not permitted',
          );
        }
        const nextAssignedOrgId =
          current.assignedOrganizationId === null && center.organizationId
            ? center.organizationId
            : undefined;
        const updated = await transaction.updateCenterIfCurrent(
          id,
          current.centerId,
          centerId,
          nextAssignedOrgId,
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
        if (
          nextAssignedOrgId &&
          typeof transaction.createOrganizationAssignmentHistory === 'function'
        ) {
          await transaction.createOrganizationAssignmentHistory({
            requestId: id,
            previousOrganizationId: null,
            newOrganizationId: nextAssignedOrgId,
            changedByStaffId: actor.staffUserId,
            actorType: 'staff',
            reason,
          });
        }
        return {
          id,
          centerId,
          ...(nextAssignedOrgId
            ? { assignedOrganizationId: nextAssignedOrgId }
            : {}),
        };
      });
    },

    async assignOrganization({ id, organizationId, reason, actor }) {
      if (!actor?.platformAdmin) {
        throw new ApiError(
          403,
          'REQUEST_OPERATION_FORBIDDEN',
          'Request operation is not permitted',
        );
      }
      return repository.transaction(async (transaction) => {
        await requireStaffRecord(transaction, actor.staffUserId);
        const current = await transaction.findMutationState(id, actor);
        requireRequest(current);
        if (!['new', 'in_review'].includes(current.status)) {
          throw conflict(
            'REQUEST_NOT_REASSIGNABLE',
            'Only new or in-review requests can change organization assignment',
          );
        }
        if (organizationId !== null) {
          const organization =
            await transaction.findOrganizationById(organizationId);
          if (!organization) throw notFound('Organization not found');
        }
        const previousOrganizationId = current.assignedOrganizationId ?? null;
        if (previousOrganizationId === organizationId) {
          throw conflict(
            'SAME_ORGANIZATION_ASSIGNMENT',
            'Request already has this organization assignment',
          );
        }
        const updated = await transaction.updateAssignedOrganizationIfCurrent(
          id,
          previousOrganizationId,
          organizationId,
        );
        if (updated.count !== 1) {
          throw conflict(
            'CONCURRENT_REQUEST_CHANGE',
            'Request changed concurrently; reload and retry',
          );
        }
        const history = await transaction.createOrganizationAssignmentHistory({
          requestId: id,
          previousOrganizationId,
          newOrganizationId: organizationId,
          changedByStaffId: actor.staffUserId,
          actorType: 'staff',
          reason,
        });
        if (typeof transaction.createAdminAuditLog === 'function') {
          await transaction.createAdminAuditLog({
            actorStaffId: actor.staffUserId,
            action: 'request_organization_assigned',
            targetType: 'assistance_request',
            targetId: id,
            organizationId: organizationId ?? previousOrganizationId,
            metadata: {
              historyId: history.id,
              previousOrganizationId,
              newOrganizationId: organizationId,
              reason,
            },
          });
        }
        return { id, centerId: current.centerId, organizationId };
      });
    },

    async overridePriority({ id, score, reason, actor }) {
      return repository.transaction(async (transaction) => {
        await requireStaffRecord(transaction, actor.staffUserId);
        const current = await transaction.findMutationState(id, actor);
        requireRequest(current);
        await authorize({
          operation: 'request.priority.override',
          actor,
          organizationId:
            current.assignedOrganizationId ?? current.center?.organizationId,
        });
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

    async deleteRequest({ id, actor }) {
      if (!actor?.platformAdmin) {
        throw new ApiError(
          403,
          'REQUEST_OPERATION_FORBIDDEN',
          'Request operation is not permitted',
        );
      }
      return repository.transaction(async (transaction) => {
        await requireStaffRecord(transaction, actor.staffUserId);
        const deleted = await transaction.securelyDeleteRequest(
          id,
          actor.staffUserId,
        );
        if (!deleted) throw notFound('Assistance request not found');
        return deleted;
      });
    },
  };
}
