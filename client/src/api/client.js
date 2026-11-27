const apiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? '/api/v1';

export class ApiClientError extends Error {
  constructor(message, { status, code, details } = {}) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function apiRequest(path, options = {}) {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    ...options,
    headers: {
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiClientError(
      payload?.error?.message ?? 'تعذر الاتصال بالخدمة. حاول مرة أخرى.',
      {
        status: response.status,
        code: payload?.error?.code,
        details: payload?.error?.details,
      },
    );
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
  listCenters: (parameters = {}) =>
    apiRequest(`/centers${queryString(parameters)}`),
  getCenter: (id) => apiRequest(`/centers/${id}`),
  submitRequest: ({ centerId, text }) =>
    apiRequest('/requests', {
      method: 'POST',
      body: JSON.stringify({ center_id: centerId, text }),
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
