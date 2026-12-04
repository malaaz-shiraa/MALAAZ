# Center ownership administration API

These endpoints require an authenticated `platform_admin`; the mutation also requires CSRF proof. Ownership is always explicit. `managed_by`, names, locations, and dataset text are never used to infer ownership.

- `GET /api/v1/admin/centers` supports `page`, `pageSize`, `search`, `organizationId`, `unassigned=true|false`, center `type`, and operational `status`.
- `GET /api/v1/admin/centers/:id/ownership` returns the current organization, immutable ownership history, the current `statusNote`/`statusUpdatedAt`, and the latest 25 entries of `statusHistory`.
- `PUT /api/v1/admin/centers/:id/ownership` accepts `{ "organizationId": "uuid-or-null", "reason": "..." }`.

Setting `organizationId` to `null` removes the association. Every change conditionally updates the expected current owner in a serializable transaction, appends `center_ownership_history`, and appends an administrative audit event. Concurrent or no-op changes return 409.

Ownership history is protected from update and deletion by a PostgreSQL trigger. Center deletion, organization inference, and bulk automatic assignment are not exposed.

## Center records (create and edit)

`GET /api/v1/admin/centers/:id/ownership` also returns the record itself: `latitude`, `longitude`, `phone` (the stored number, even when it is not published), `phonePublic`, `managedBy`, `source`, `isDemonstration`, `createdAt` and `updatedAt`. The list marks demonstration rows with `isDemonstration`.

`POST /api/v1/admin/centers` (platform administrators, CSRF required) creates a verified center:

```json
{
  "name": "مركز …",
  "type": "aid_center | hospital | clinic | water_point",
  "governorate": "الجيزة",
  "city": "الدقي",
  "latitude": 30.038,
  "longitude": 31.211,
  "phone": "0233334444",
  "phonePublic": true,
  "managedBy": null
}
```

- `governorate` must be one of the 27 Egyptian governorates (Arabic names, `EGYPT_GOVERNORATES` in `center-ownership.schemas.js`).
- Coordinates must lie inside Egypt's bounding box (latitude 22–31.7, longitude 24.7–36.9); they are rounded to 6 decimals.
- `phone` may contain digits, `+ - ( ) / ; ,` and spaces, with at least 3 digits, or be `null`. `phonePublic` defaults to `true`; set it to `false` for a number that must not be published (for example a personal mobile).
- The body is strict: unknown keys return 400.
- The center is created `active`, `source = 'staff'`, never a demonstration. One serializable transaction writes the center, its first `center_status_history` row and a `center_created` audit event (the audit records whether a phone exists, never the number). Response: `201` with the record.

`PATCH /api/v1/admin/centers/:id` (platform administrators, CSRF required) edits it. Send only the fields that change, plus `expectedUpdatedAt` (the `updatedAt` you read) and a `reason`:

- `409 CONCURRENT_CENTER_CHANGE`: someone changed the record since you read it.
- `409 CENTER_UNCHANGED`: nothing would change.
- `409 CENTER_TYPE_LOCKED`: the type can't change once requests or donations reference the center.
- `409 DEMONSTRATION_CENTER_READ_ONLY`: demonstration records can't be edited (create a real center instead).
- The change and a `center_updated` audit event (`{changes: {field: {from, to}}, reason}`; for the phone only `{changed: true}`) are written in one serializable transaction.

Operational status (activate, close, mark damaged or permanently unavailable) is changed only through the status endpoint below, so that every change gets its history row.

## Center operational status

`PATCH /api/v1/admin/centers/:id/status` (platform administrators, CSRF required) accepts `{ "status": "active|temporarily_closed|damaged|permanently_unavailable", "note": "..." }`.

It applies the approved lifecycle from `docs/database/business-rules.md`:

- A `note` is required for every status other than `active` (400 otherwise; also enforced by the `center_status_history_unavailable_note_check` constraint).
- `permanently_unavailable` is terminal (409 `CENTER_STATUS_TRANSITION_NOT_ALLOWED`).
- A no-op change returns 409 `CENTER_STATUS_UNCHANGED`; a concurrent change returns 409 `CONCURRENT_CENTER_STATUS_CHANGE`.
- The center update and the `center_status_history` row (actor and note) are written in one serializable transaction.

Existing requests keep their assignment. Open requests (`new`, `in_review`) at an unavailable center are flagged to staff and require an explicit decision; nothing is reassigned automatically. New citizen submissions to the center are rejected with 409 `CENTER_NOT_ELIGIBLE`.

Whether NGO roles may also change the status of centers their organization owns is an open policy decision; until it is made, only platform administrators can.
