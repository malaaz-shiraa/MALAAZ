# Staff authentication and dashboard API

All responses use the existing API envelope. Cookies are sent with `credentials: include`. Staff credentials and request text must never be logged.

## Authentication

- `POST /api/v1/auth/login` — `{ "username": "…", "password": "…" }`; sets session and CSRF cookies. Login failures are generic.
- `GET /api/v1/auth/me` — returns safe identity, effective roles, organizations, and permissions.
- `POST /api/v1/auth/logout` — requires the session plus `X-CSRF-Token`; revokes the session.
- `POST /api/v1/auth/change-password` — `{ "currentPassword": "…", "newPassword": "…", "newPasswordConfirmation": "…" }`, CSRF protected; the new values must be non-empty and match exactly, and every session is revoked after success.

There is no registration endpoint.

## Dashboard

- `GET /api/v1/dashboard/summary` — authorized aggregates by status, need type, exact priority score, and recent status activity. It never returns citizen request text.
- `GET /api/v1/requests` and `GET /api/v1/requests/:id` — protected and tenant-scoped. Existing filters and pagination apply.

Priority is grouped by exact score because no priority bands are approved. All request mutations return `WORKFLOW_POLICY_PENDING` until a permission policy is approved.
