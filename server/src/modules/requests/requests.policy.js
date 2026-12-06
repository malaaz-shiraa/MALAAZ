import { ApiError } from '../../lib/api-error.js';

const allowedRoles = {
  'request.accept': new Set(['ngo_admin', 'ngo_operator']),
  'request.deliver': new Set(['ngo_admin', 'ngo_operator']),
  'request.reject': new Set(['ngo_admin', 'ngo_operator']),
  'request.cancel': new Set(['ngo_admin']),
  'request.reassign': new Set(['ngo_admin']),
  'request.priority.override': new Set(['ngo_admin']),
};

export function authorizeRequestOperation({
  operation,
  actor,
  organizationId,
}) {
  if (actor?.platformAdmin) return;
  const membership = actor?.organizations?.find(
    (item) => item.id === organizationId,
  );
  if (!membership || !allowedRoles[operation]?.has(membership.role)) {
    throw new ApiError(
      403,
      'REQUEST_OPERATION_FORBIDDEN',
      'Request operation is not permitted',
    );
  }
}

export function requestCapabilities(actor, organizationId) {
  if (actor?.platformAdmin) {
    return [
      'accept',
      'deliver',
      'reject',
      'cancel',
      'reopen',
      'reassign',
      'assign_organization',
      'priority_override',
      'delete',
    ];
  }
  const role = actor?.organizations?.find(
    (item) => item.id === organizationId,
  )?.role;
  if (role === 'ngo_admin')
    return [
      'accept',
      'deliver',
      'reject',
      'cancel',
      'reassign',
      'priority_override',
    ];
  if (role === 'ngo_operator') return ['accept', 'deliver', 'reject'];
  return [];
}
