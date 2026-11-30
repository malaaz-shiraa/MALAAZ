# Center operational status policy

Status: **approved and active** (policy activation sprint, 2026-11-30).

## Permissions

| Role             | May change the status of                                                                                 |
| ---------------- | -------------------------------------------------------------------------------------------------------- |
| `platform_admin` | any center                                                                                               |
| `ngo_admin`      | only centers whose `organization_id` is an organization where they hold an active `ngo_admin` membership |
| `ngo_operator`   | none (read-only)                                                                                         |
| `ngo_viewer`     | none (read-only)                                                                                         |

Ownership is only the explicit `Center.organizationId`. It is never inferred
from `managed_by`, names, governorate, city or location. The rule is
implemented in `server/src/modules/center-ownership/center-status.policy.js`
and evaluated inside the transaction against the center's current owner.

## API

| Method and path                          | Who                                                                   | Notes                                                                                     |
| ---------------------------------------- | --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `GET /api/v1/centers/:id/status`         | platform admins; active members of the owning organization (any role) | Status, note, last 25 history entries, `canChangeStatus`. 404 outside scope. `no-store`.  |
| `PATCH /api/v1/centers/:id/status`       | platform admins; `ngo_admin` of the owning organization               | Body `{ status, expectedStatus, reason }`. CSRF required. Returns the scoped status view. |
| `PATCH /api/v1/admin/centers/:id/status` | platform admins                                                       | Same body and rules. Returns the admin center view.                                       |

`GET /api/v1/dashboard/centers` also returns `canChangeStatus` for each center.

### Rules enforced by the server

- An authenticated, active staff session and CSRF proof are required.
- `reason` is required for every change, including reactivation (1–1000
  characters after trimming). It becomes the center's status note, which the
  public centers API shows to citizens, so it must not contain personal data.
- `expectedStatus` is the status the user saw. If the center has changed since,
  the server answers 409 `CONCURRENT_CENTER_STATUS_CHANGE` instead of
  overwriting it. Transient serialization aborts are retried up to three times
  inside one request.
- Callers who are not allowed get **403 `CENTER_STATUS_FORBIDDEN`** whether the
  center belongs to another organization or does not exist, so ownership is
  not revealed. Authorization is checked before any state comparison.
- The approved lifecycle still applies. `permanently_unavailable` is terminal,
  and a no-op change answers 409 `CENTER_STATUS_UNCHANGED`.
- One serializable transaction holds the center update (conditioned on the
  expected status and the unchanged owner), a `center_status_history` row
  (actor and reason), and an administrative audit event
  `center_status_changed` (organization, from, to, reason, history id).

## Database

Migration `20261130090000_center_status_audit` (additive) adds the
`center_status_changed` audit action and the `center_status_history_immutable`
trigger. The trigger reuses `prevent_administrative_audit_mutation()`, so a
rejected UPDATE or DELETE reports "administrative audit logs are immutable".
`changed_by_staff_id` stays `ON DELETE SET NULL`. With the trigger, deleting a
staff user who changed a center status fails. Staff are deactivated, never
deleted.

## Business effects

- An inactive center receives no new requests. Submissions return 409
  `CENTER_NOT_ELIGIBLE`, and the citizen form no longer offers it.
- Existing requests, their history and their AI assessments are untouched and
  stay accessible to the owning organization. Nothing is deleted or reassigned
  automatically; open requests are flagged for an explicit staff decision.
- Reactivation makes the center eligible again under the existing rules.
