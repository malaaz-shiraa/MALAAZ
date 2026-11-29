# Center ownership administration API

These endpoints require an authenticated `platform_admin`; the mutation also requires CSRF proof. Ownership is always explicit. `managed_by`, names, locations, and dataset text are never used to infer ownership.

- `GET /api/v1/admin/centers` supports `page`, `pageSize`, `search`, `organizationId`, `unassigned=true|false`, center `type`, and operational `status`.
- `GET /api/v1/admin/centers/:id/ownership` returns the current organization, immutable ownership history, the current `statusNote`/`statusUpdatedAt`, and the latest 25 entries of `statusHistory`.
- `PUT /api/v1/admin/centers/:id/ownership` accepts `{ "organizationId": "uuid-or-null", "reason": "..." }`.

Setting `organizationId` to `null` removes the association. Every change conditionally updates the expected current owner in a serializable transaction, appends `center_ownership_history`, and appends an administrative audit event. Concurrent or no-op changes return 409.

Ownership history is protected from update and deletion by a PostgreSQL trigger. Center deletion, organization inference, and bulk automatic assignment are not exposed.

## Center operational status

`PATCH /api/v1/admin/centers/:id/status` (platform administrators, CSRF required) accepts `{ "status": "active|temporarily_closed|damaged|permanently_unavailable", "note": "..." }`.

It applies the approved lifecycle from `docs/database/business-rules.md`:

- A `note` is required for every status other than `active` (400 otherwise; also enforced by the `center_status_history_unavailable_note_check` constraint).
- `permanently_unavailable` is terminal (409 `CENTER_STATUS_TRANSITION_NOT_ALLOWED`).
- A no-op change returns 409 `CENTER_STATUS_UNCHANGED`; a concurrent change returns 409 `CONCURRENT_CENTER_STATUS_CHANGE`.
- The center update and the `center_status_history` row (actor and note) are written in one serializable transaction.

Existing requests keep their assignment. Open requests (`new`, `in_review`) at an unavailable center are flagged to staff and require an explicit decision; nothing is reassigned automatically. New citizen submissions to the center are rejected with 409 `CENTER_NOT_ELIGIBLE`.

Whether NGO roles may also change the status of centers their organization owns is an open policy decision; until it is made, only platform administrators can.
