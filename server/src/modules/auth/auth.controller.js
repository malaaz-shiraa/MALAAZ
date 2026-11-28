import {
  STAFF_CSRF_COOKIE,
  STAFF_SESSION_COOKIE,
} from '../../middleware/authorization.js';
const cookieBase = {
  sameSite: 'strict',
  secure: process.env.NODE_ENV === 'production',
  path: '/',
};
export function createAuthController(service) {
  return {
    async login(request, response) {
      const result = await service.login(request.validated.body);
      response.cookie(STAFF_SESSION_COOKIE, result.token, {
        ...cookieBase,
        httpOnly: true,
        expires: result.expiresAt,
      });
      response.cookie(STAFF_CSRF_COOKIE, result.csrf, {
        ...cookieBase,
        httpOnly: false,
        expires: result.expiresAt,
      });
      response.json({ success: true, data: { expiresAt: result.expiresAt } });
    },
    me(request, response) {
      const {
        staffUserId: id,
        displayName,
        username,
        roles,
        organizations,
        permissions,
      } = request.auth;
      response.json({
        success: true,
        data: { id, displayName, username, roles, organizations, permissions },
      });
    },
    async logout(request, response) {
      await service.logout(request.auth.sessionId);
      response.clearCookie(STAFF_SESSION_COOKIE, cookieBase);
      response.clearCookie(STAFF_CSRF_COOKIE, cookieBase);
      response.status(204).end();
    },
    async changePassword(request, response) {
      await service.changePassword({
        staffUserId: request.auth.staffUserId,
        ...request.validated.body,
      });
      response.clearCookie(STAFF_SESSION_COOKIE, cookieBase);
      response.clearCookie(STAFF_CSRF_COOKIE, cookieBase);
      response.status(204).end();
    },
  };
}
