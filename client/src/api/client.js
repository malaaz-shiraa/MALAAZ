import { CENTER_PAGE_SIZE } from '../pwa/config.js';

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? '/api/v1';

export class ApiClientError extends Error {
  constructor(message, { status, code, details, retryAfterMs } = {}) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.retryAfterMs = retryAfterMs;
  }
}

async function apiRequest(path, options = {}) {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    credentials: 'include',
    ...options,
    headers: {
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const retryAfter = response.headers?.get?.('retry-after');
    const retryAfterMs = retryAfter
      ? /^\d+$/.test(retryAfter)
        ? Number(retryAfter) * 1000
        : Math.max(0, new Date(retryAfter).getTime() - Date.now())
      : undefined;
    throw new ApiClientError(
      payload?.error?.message ?? 'تعذر الاتصال بالخدمة. حاول مرة أخرى.',
      {
        status: response.status,
        code: payload?.error?.code,
        details: payload?.error?.details,
        retryAfterMs,
      },
    );
  }
  if (response.headers?.get?.('x-malaz-cache') === 'stale') {
    return { ...payload, meta: { ...payload?.meta, stale: true } };
  }
  return payload;
}

function queryString(parameters) {
  const query = new URLSearchParams();
  Object.entries(parameters).forEach(([key, value]) => {
    if (value !== '' && value !== undefined && value !== null) {
      query.set(key, String(value));
    }
  });
  const value = query.toString();
  return value ? `?${value}` : '';
}

export const api = {
  login: (credentials) =>
    apiRequest('/auth/login', {
      method: 'POST',
      body: JSON.stringify(credentials),
    }),
  me: () => apiRequest('/auth/me'),
  logout: () =>
    apiRequest('/auth/logout', {
      method: 'POST',
      headers: { 'X-CSRF-Token': readCookie('malaz_staff_csrf') },
    }),
  dashboardSummary: () => apiRequest('/dashboard/summary'),
  listStaffRequests: (parameters = {}) =>
    apiRequest(`/requests${queryString(parameters)}`),
  getStaffRequest: (id) => apiRequest(`/requests/${id}`),
  listEligibleRequestCenters: (id) =>
    apiRequest(`/requests/${id}/eligible-centers`),
  // Delivering records the amount spent (EGP): amountSpent is required for
  // "delivered" and omitted otherwise.
  changeRequestStatus: (id, status, reason, amountSpent) =>
    staffMutation(`/requests/${id}/status`, 'PATCH', {
      status,
      reason,
      ...(amountSpent === undefined ? {} : { amount_spent: amountSpent }),
    }),
  rejectRequest: (id, reason) =>
    staffMutation(`/requests/${id}/reject`, 'POST', { reason }),
  cancelRequest: (id, reason) =>
    staffMutation(`/requests/${id}/cancel`, 'POST', { reason }),
  reopenRequest: (id, reason) =>
    staffMutation(`/requests/${id}/reopen`, 'POST', { reason }),
  reassignRequest: (id, centerId, reason) =>
    staffMutation(`/requests/${id}/reassign`, 'POST', { centerId, reason }),
  assignRequestOrganization: (id, organizationId, reason) =>
    staffMutation(`/requests/${id}/assign-organization`, 'POST', {
      organizationId,
      reason,
    }),
  overrideRequestPriority: (id, score, reason) =>
    staffMutation(`/requests/${id}/priority-overrides`, 'POST', {
      score,
      reason,
    }),
  deleteRequest: (id) => staffMutation(`/requests/${id}`, 'DELETE'),
  listOrganizations: (parameters = {}) =>
    apiRequest(`/admin/organizations${queryString(parameters)}`),
  getOrganization: (id) => apiRequest(`/admin/organizations/${id}`),
  createOrganization: (body) =>
    staffMutation('/admin/organizations', 'POST', body),
  updateOrganization: (id, body) =>
    staffMutation(`/admin/organizations/${id}`, 'PATCH', body),
  setOrganizationActive: (id, active) =>
    staffMutation(`/admin/organizations/${id}/activation`, 'POST', { active }),
  listStaff: (parameters = {}) =>
    apiRequest(`/admin/staff${queryString(parameters)}`),
  getStaff: (id) => apiRequest(`/admin/staff/${id}`),
  createStaff: (body) => staffMutation('/admin/staff', 'POST', body),
  setStaffActive: (id, active) =>
    staffMutation(`/admin/staff/${id}/activation`, 'POST', { active }),
  revokeStaffSessions: (id) =>
    staffMutation(`/admin/staff/${id}/revoke-sessions`, 'POST'),
  createMembership: (id, body) =>
    staffMutation(`/admin/staff/${id}/memberships`, 'POST', body),
  updateMembership: (id, membershipId, body) =>
    staffMutation(
      `/admin/staff/${id}/memberships/${membershipId}`,
      'PATCH',
      body,
    ),
  deactivateMembership: (id, membershipId) =>
    staffMutation(`/admin/staff/${id}/memberships/${membershipId}`, 'DELETE'),
  listOwnedCenters: (parameters = {}) =>
    apiRequest(`/admin/centers${queryString(parameters)}`),
  getCenterOwnership: (id) => apiRequest(`/admin/centers/${id}/ownership`),
  changeCenterOwnership: (id, body) =>
    staffMutation(`/admin/centers/${id}/ownership`, 'PUT', body),
  // Platform-admin center management (create / edit; audited).
  createCenter: (body) => staffMutation('/admin/centers', 'POST', body),
  updateCenter: (id, body) =>
    staffMutation(`/admin/centers/${id}`, 'PATCH', body),
  changeCenterVerification: (id, body) =>
    staffMutation(`/admin/centers/${id}/verification`, 'PATCH', body),
  changeCenterCategories: (id, body) =>
    staffMutation(`/admin/centers/${id}/categories`, 'PATCH', body),
  // Revokes every session of the account, this one included (204).
  changePassword: (body) =>
    staffMutation('/auth/change-password', 'POST', body),
  // Unified staff route: platform admins (any center) and NGO admins (own
  // centers). The server decides per center.
  centerStatus: (id) => apiRequest(`/centers/${id}/status`),
  changeCenterStatus: (id, body) =>
    staffMutation(`/centers/${id}/status`, 'PATCH', body),
  dashboardCenters: () => apiRequest('/dashboard/centers'),
  // Financial summary scoped to the session (aggregates only).
  dashboardFinance: () => apiRequest('/dashboard/finance'),
  // Donors' names: platform administrators only (donations:read).
  listDonations: (parameters = {}) =>
    apiRequest(`/donations${queryString(parameters)}`),
  listCenters: (parameters = {}) =>
    apiRequest(`/centers${queryString(parameters)}`),
  listAssignmentLocations: (parameters = {}) =>
    apiRequest(
      `/assignment-locations${queryString({ page: 1, pageSize: 500, ...parameters })}`,
    ),
  async listActiveAssignmentLocations() {
    const pageSize = 500;
    const firstPage = await apiRequest(
      `/assignment-locations?page=1&pageSize=${pageSize}`,
    );
    const totalPages = firstPage.meta?.totalPages ?? 1;
    if (totalPages <= 1) return firstPage;
    const remainingPages = await Promise.all(
      Array.from({ length: Math.max(0, totalPages - 1) }, (_, index) =>
        apiRequest(
          `/assignment-locations?page=${index + 2}&pageSize=${pageSize}`,
        ),
      ),
    );
    const unique = new Map();
    [firstPage, ...remainingPages].forEach((page) => {
      (page.data ?? []).forEach((loc) => unique.set(loc.id, loc));
    });
    return {
      data: [...unique.values()],
      meta: {
        ...firstPage.meta,
        total: firstPage.meta?.total ?? unique.size,
        stale: [firstPage, ...remainingPages].some((page) => page.meta?.stale),
      },
    };
  },
  // Same URLs the service worker warms for offline use (pwa/config.js).
  listActiveAidCenters: () =>
    apiRequest(
      `/centers${queryString({ type: 'aid_center', status: 'active', pageSize: CENTER_PAGE_SIZE })}`,
    ),
  async listAllCenters() {
    const pageSize = CENTER_PAGE_SIZE;
    const firstPage = await apiRequest(
      `/centers${queryString({ page: 1, pageSize })}`,
    );
    const totalPages = firstPage.meta?.totalPages ?? 1;
    const remainingPages = await Promise.all(
      Array.from({ length: Math.max(0, totalPages - 1) }, (_, index) =>
        apiRequest(`/centers${queryString({ page: index + 2, pageSize })}`),
      ),
    );
    const uniqueCenters = new Map();
    [firstPage, ...remainingPages].forEach((page) => {
      page.data.forEach((center) => uniqueCenters.set(center.id, center));
    });
    return {
      data: [...uniqueCenters.values()],
      meta: {
        total: firstPage.meta?.total ?? uniqueCenters.size,
        stale: [firstPage, ...remainingPages].some((page) => page.meta?.stale),
      },
    };
  },
  getCenter: (id) => apiRequest(`/centers/${id}`),
  submitRequest: ({ centerId, text, idempotencyKey }) =>
    apiRequest('/requests', {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify({ center_id: centerId, text }),
    }),
  // Public donation. The same key is reused for every retry of one donation,
  // so a lost response never records it twice.
  submitDonation: (donation, idempotencyKey) =>
    apiRequest('/donations', {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify(donation),
    }),
  // Public aggregates (no donor or request data).
  publicStats: () => apiRequest('/stats/public'),
  fundingShortages: () => apiRequest('/stats/shortages'),
  // Citizen assistant: one message + structured context; stores nothing.
  conversationTurn: (turn, { signal } = {}) =>
    apiRequest('/conversation/turn', {
      method: 'POST',
      body: JSON.stringify(turn),
      signal,
    }),
  trackRequest: (trackingCode) =>
    apiRequest('/tracking/lookup', {
      method: 'POST',
      body: JSON.stringify({ trackingCode }),
    }),
  listGuide: (parameters = {}) =>
    apiRequest(`/guide${queryString(parameters)}`),
  getGuideArticle: (id) => apiRequest(`/guide/${id}`),
};

function readCookie(name) {
  return (
    document.cookie
      .split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith(`${name}=`))
      ?.slice(name.length + 1) ?? ''
  );
}

function staffMutation(path, method, body) {
  return apiRequest(path, {
    method,
    headers: { 'X-CSRF-Token': readCookie('malaz_staff_csrf') },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
