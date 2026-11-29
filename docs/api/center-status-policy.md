# Center operational status — policy gate

Status: **proposed, not approved.** Nothing in this document is active.

## Current behavior

`PATCH /api/v1/admin/centers/:id/status` requires an authenticated platform
administrator and CSRF proof. It applies the approved lifecycle: a note is
required when a center becomes unavailable, and `permanently_unavailable` is
terminal. The change is recorded in `center_status_history`. NGO roles cannot
change center status.

## Proposed policy

| Role             | May change status of                                                                                     |
| ---------------- | -------------------------------------------------------------------------------------------------------- |
| `platform_admin` | any center                                                                                               |
| `ngo_admin`      | only centers whose `organization_id` is an organization where they hold an active `ngo_admin` membership |
| `ngo_operator`   | none                                                                                                     |
| `ngo_viewer`     | none                                                                                                     |

Additional proposed requirements:

- A reason is required for **every** change, including reactivation. Today it
  is optional when returning to `active`.
- Every change writes an immutable administrative audit event
  (`center_status_changed`), and `center_status_history` becomes immutable.
- An inactive center never receives new requests. This already holds:
  submissions return 409 `CENTER_NOT_ELIGIBLE`.
- Existing requests stay accessible and are never deleted or reassigned
  silently. This already holds; open requests are flagged and need an explicit
  staff decision.
- Ownership is only the explicit `organization_id`, never inferred from
  `managed_by`, names or location.

## Prepared (inactive)

- `server/src/modules/center-ownership/center-status.policy.js` contains
  `canChangeCenterStatus(actor, center)`, gated by
  `NGO_ADMIN_CENTER_STATUS_APPROVED = false`.
- `server/test/center-status.policy.test.js` covers the current behavior and
  the proposed one, including other-organization, unowned-center and
  mixed-role cases.
- `server/prisma/proposed-migrations/0002_center_status_audit/migration.sql`
  adds the `center_status_changed` audit action and an immutability trigger on
  `center_status_history`. It was rehearsed on an isolated restored copy:
  existing rows were preserved, UPDATE and DELETE were rejected, and the new
  action could be recorded. It is not in `prisma/migrations/`, so it is never
  applied.

## Checklist once approved

1. Promote the proposed SQL to a timestamped migration and add
   `center_status_changed` to `AdministrativeAuditAction` in `schema.prisma`.
   Rehearse with `db:verify-restore` on a restored copy, then
   `db:migrate:deploy`.
2. Set `NGO_ADMIN_CENTER_STATUS_APPROVED = true`.
3. Add an NGO route, for example `PATCH /api/v1/centers/:id/status` with
   `requireAuthenticatedStaff` and `requireCsrf`. Load the center's
   `organizationId` inside the serializable transaction and reject with 403
   unless `canChangeCenterStatus` allows it. Reuse the service transition rules.
4. Make `note` required for every status, including `active`, and write the
   audit event in the same transaction.
5. Add API tests for 403 cases (other organization, operator, viewer, unowned
   center) and a browser test with an `ngo_admin` session.
6. Show the status control on the dashboard map's center panel for `ngo_admin`.
