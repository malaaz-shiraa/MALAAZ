import { ApiError } from '../lib/api-error.js';

// Authentication/session policy is intentionally outside this milestone. A
// future trusted authenticator must populate request.auth; HTTP input alone
// cannot create this context.
export function noStaffAuthenticator(_request, _response, next) {
  next();
}

export function requireStaff(request, _response, next) {
  if (!request.auth?.staffUserId) {
    return next(
      new ApiError(
        401,
        'STAFF_AUTH_REQUIRED',
        'Staff authentication is required',
      ),
    );
  }

  return next();
}

export function requirePrivilegedStaff(request, _response, next) {
  if (!request.auth?.staffUserId) return requireStaff(request, _response, next);
  if (!request.auth.privileged) {
    return next(
      new ApiError(
        403,
        'PRIVILEGED_STAFF_REQUIRED',
        'A privileged staff policy is required',
      ),
    );
  }
  return next();
}
