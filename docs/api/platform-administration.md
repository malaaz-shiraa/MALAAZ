# Platform administration API

Every endpoint requires an authenticated `platform_admin`. Mutations additionally require the current CSRF token. There is no public registration and no endpoint accepts `isPlatformAdmin`; additional platform administrators remain a deliberate bootstrap/security-policy decision.

## Organizations

- `GET /api/v1/admin/organizations?page=&pageSize=&search=`
- `POST /api/v1/admin/organizations` — `{ "name": "..." }`
- `GET /api/v1/admin/organizations/:id`
- `PATCH /api/v1/admin/organizations/:id` — `{ "name": "..." }`
- `POST /api/v1/admin/organizations/:id/activation` — `{ "active": true|false }`

Creating an organization never assigns centers. Deactivation revokes sessions of its active members and removes that organization from future authorization contexts.

## Staff and memberships

- `GET /api/v1/admin/staff?page=&pageSize=&search=`
- `POST /api/v1/admin/staff` — username, display name, matching non-empty `password` and `passwordConfirmation`, and optional NGO memberships. Passwords are preserved exactly and have no complexity rule.
- `GET /api/v1/admin/staff/:id`
- `POST /api/v1/admin/staff/:id/activation` — `{ "active": true|false }`
- `POST /api/v1/admin/staff/:id/revoke-sessions`
- `POST /api/v1/admin/staff/:id/memberships` — organization ID and one of `ngo_admin`, `ngo_operator`, `ngo_viewer`.
- `PATCH /api/v1/admin/staff/:id/memberships/:membershipId` — role and/or active state.
- `DELETE /api/v1/admin/staff/:id/memberships/:membershipId` — soft-deactivates the membership.

Membership changes revoke the affected user's active sessions. The response DTOs never include password hashes or session digests.

## Audit trail

Administrative changes append to `administrative_audit_logs` in the same transaction as the change. Metadata is restricted to safe before/after administrative attributes. Passwords, cookies, tokens, request text, tracking codes, and digests are never stored.

PostgreSQL also rejects `UPDATE` and `DELETE` against audit rows through the `administrative_audit_logs_immutable` trigger. Retention or legal-erasure requirements therefore need a separately reviewed privileged migration, not application code.
