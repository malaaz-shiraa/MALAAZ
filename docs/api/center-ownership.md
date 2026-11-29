# Center ownership administration API

These endpoints require an authenticated `platform_admin`; the mutation also requires CSRF proof. Ownership is always explicit. `managed_by`, names, locations, and dataset text are never used to infer ownership.

- `GET /api/v1/admin/centers` supports `page`, `pageSize`, `search`, `organizationId`, `unassigned=true|false`, and center `type`.
- `GET /api/v1/admin/centers/:id/ownership` returns the current organization and immutable ownership history.
- `PUT /api/v1/admin/centers/:id/ownership` accepts `{ "organizationId": "uuid-or-null", "reason": "..." }`.

Setting `organizationId` to `null` removes the association. Every change conditionally updates the expected current owner in a serializable transaction, appends `center_ownership_history`, and appends an administrative audit event. Concurrent or no-op changes return 409.

Ownership history is protected from update and deletion by a PostgreSQL trigger. Center deletion, organization inference, and bulk automatic assignment are not exposed.
