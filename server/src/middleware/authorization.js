import { createHash, timingSafeEqual } from 'node:crypto';
import { ApiError } from '../lib/api-error.js';

export const STAFF_SESSION_COOKIE = 'malaz_staff_session';
export const STAFF_CSRF_COOKIE = 'malaz_staff_csrf';
// donations:read lists donors' names (GET /donations): platform
// administrators only. Organization roles see the aggregated public figures.
export const permissionsByRole = Object.freeze({
  platform_admin: [
    'dashboard:read',
    'requests:read',
    'platform:admin',
    'donations:read',
  ],
  ngo_admin: ['dashboard:read', 'requests:read'],
  ngo_operator: ['dashboard:read', 'requests:read'],
  ngo_viewer: ['dashboard:read', 'requests:read'],
});
function parseCookies(header = '') {
  return Object.fromEntries(
    header
      .split(';')
      .map((entry) => entry.trim().split('='))
      .filter(([name, value]) => name && value)
      .map(([name, value]) => [name, decodeURIComponent(value)]),
  );
}
export const digestSecret = (value) =>
  createHash('sha256').update(value).digest();
export function createStaffAuthenticator(prisma) {
  return async function authenticateStaff(request, _response, next) {
    try {
      const token = parseCookies(request.headers.cookie)[STAFF_SESSION_COOKIE];
      if (!token) return next();
      const session = await prisma.staffSession.findFirst({
        where: {
          tokenDigest: digestSecret(token),
          revokedAt: null,
          expiresAt: { gt: new Date() },
          staffUser: { isActive: true },
        },
        select: {
          id: true,
          csrfDigest: true,
          staffUser: {
            select: {
              id: true,
              displayName: true,
              usernameNormalized: true,
              isPlatformAdmin: true,
              memberships: {
                where: { isActive: true, organization: { isActive: true } },
                select: {
                  role: true,
                  organization: { select: { id: true, name: true } },
                },
              },
            },
          },
        },
      });
      if (!session) return next();
      const roles = session.staffUser.isPlatformAdmin
        ? ['platform_admin']
        : session.staffUser.memberships.map(({ role }) => role);
      request.auth = {
        sessionId: session.id,
        csrfDigest: session.csrfDigest,
        staffUserId: session.staffUser.id,
        displayName: session.staffUser.displayName,
        username: session.staffUser.usernameNormalized,
        roles,
        organizationIds: session.staffUser.memberships.map(
          ({ organization }) => organization.id,
        ),
        organizations: session.staffUser.memberships.map(
          ({ role, organization }) => ({ ...organization, role }),
        ),
        permissions: [
          ...new Set(roles.flatMap((role) => permissionsByRole[role])),
        ],
        platformAdmin: session.staffUser.isPlatformAdmin,
      };
      return next();
    } catch (error) {
      return next(error);
    }
  };
}
export function noStaffAuthenticator(_request, _response, next) {
  next();
}
export function requireAuthenticatedStaff(request, _response, next) {
  if (!request.auth?.staffUserId)
    return next(
      new ApiError(
        401,
        'STAFF_AUTH_REQUIRED',
        'Staff authentication is required',
      ),
    );
  return next();
}
export const requireStaff = requireAuthenticatedStaff;
export function requirePermission(permission) {
  return (request, _response, next) => {
    if (!request.auth?.staffUserId)
      return requireAuthenticatedStaff(request, _response, next);
    if (!request.auth.permissions?.includes(permission))
      return next(new ApiError(403, 'PERMISSION_DENIED', 'Permission denied'));
    return next();
  };
}
export function requireCsrf(request, _response, next) {
  if (!request.auth) return requireAuthenticatedStaff(request, _response, next);
  const cookie = parseCookies(request.headers.cookie)[STAFF_CSRF_COOKIE];
  const header = request.get('x-csrf-token');
  if (!cookie || !header || cookie !== header)
    return next(new ApiError(403, 'CSRF_INVALID', 'CSRF validation failed'));
  const actual = digestSecret(header);
  if (
    actual.length !== request.auth.csrfDigest.length ||
    !timingSafeEqual(actual, request.auth.csrfDigest)
  )
    return next(new ApiError(403, 'CSRF_INVALID', 'CSRF validation failed'));
  return next();
}
export function requirePrivilegedStaff(_request, _response, next) {
  return next(
    new ApiError(
      403,
      'WORKFLOW_POLICY_PENDING',
      'Request workflow authorization is not enabled',
    ),
  );
}
const organizationAccessDenied = () =>
  new ApiError(403, 'ORGANIZATION_ACCESS_DENIED', 'Organization access denied');

// Authorizes the organization named in the route path (:organizationId)
// against the organizations of the authenticated session. Nothing the client
// sends in the body or query is used for the decision:
// - a route without :organizationId is refused (fail closed);
// - a body organizationId that differs from the path is rejected, so no
//   handler can act on an organization other than the authorized one.
export function requireOrganizationAccess(request, response, next) {
  if (!request.auth?.staffUserId)
    return requireAuthenticatedStaff(request, response, next);
  const id = request.params?.organizationId;
  if (typeof id !== 'string' || id.length === 0)
    return next(organizationAccessDenied());
  const bodyId = request.body?.organizationId;
  if (bodyId !== undefined && bodyId !== id)
    return next(
      new ApiError(
        400,
        'ORGANIZATION_MISMATCH',
        'organizationId in the body does not match the URL',
      ),
    );
  if (request.auth.platformAdmin || request.auth.organizationIds?.includes(id))
    return next();
  return next(organizationAccessDenied());
}

// Resolves the center's owner from the database (never from the request) and
// answers 404 for centers outside the caller's organizations.
export function requireCenterAccess(prisma) {
  return async (request, response, next) => {
    if (!request.auth?.staffUserId)
      return requireAuthenticatedStaff(request, response, next);
    try {
      const centerId = request.params?.centerId;
      if (typeof centerId !== 'string' || centerId.length === 0)
        return next(new ApiError(404, 'CENTER_NOT_FOUND', 'Center not found'));
      const center = await prisma.center.findUnique({
        where: { id: centerId },
        select: { organizationId: true },
      });
      if (
        center &&
        (request.auth.platformAdmin ||
          (center.organizationId !== null &&
            request.auth.organizationIds?.includes(center.organizationId)))
      )
        return next();
      return next(new ApiError(404, 'CENTER_NOT_FOUND', 'Center not found'));
    } catch (error) {
      return next(error);
    }
  };
}
