# Data retention, deletion and privacy

## What is stored

| Data                                             | Where                                             | Personal?                                                                     | Retention                                |
| ------------------------------------------------ | ------------------------------------------------- | ----------------------------------------------------------------------------- | ---------------------------------------- |
| Request text, need, people count                 | `assistance_requests`                             | May contain health or family details; no name, phone or location is asked for | Until an operator deletes it (see below) |
| Tracking code                                    | Server: HMAC digest only                          | Bearer credential                                                             | Same as the request                      |
| Status, assignment and priority history          | `request_*_history`, `request_priority_overrides` | Staff identity of the actor                                                   | **Immutable** (database triggers)        |
| Center status and ownership history, admin audit | `center_*_history`, `administrative_audit_logs`   | Staff identity of the actor                                                   | **Immutable**                            |
| Citizen location                                 | Nowhere                                           | n/a                                                                           | Never leaves the browser                 |
| Offline request (pending)                        | Citizen's browser (IndexedDB)                     | Request text                                                                  | Until sent, or 7 days (then "expired")   |
| Offline tracking code (after send)               | Citizen's browser                                 | Bearer credential; the text is deleted at this point                          | 7 days, or until the citizen deletes it  |

## Immutable history (migration `20261201090000_immutable_request_history`)

The database rejects `UPDATE`, `DELETE` and `TRUNCATE` on all history and
audit tables. Consequences:

- **No silent rewriting.** Who changed what and when cannot be altered by the
  application, by a bug or by a compromised API process.
- **Least privilege is required for this to hold.** The API must connect with
  a role that does not own the tables (`server/scripts/sql/runtime-role.sql`).
  An owner can disable triggers. The preview is set up this way. `malaz_dev`
  still runs as the owner until the runtime role is provisioned there.
- **Requests with history cannot be deleted through the API**, and the API
  offers no deletion. A deletion request (for example a data-subject request)
  is an **operator procedure**, done by the database owner:
  1. Take and verify a backup (`docs/operations/production.md`).
  2. In one transaction, as the owner, disable the relevant history triggers,
     delete the request and its history rows, then re-enable the triggers.
     Record why, in a ticket outside the database.
  3. Remember that older backups still contain the data; apply your backup
     retention policy.
- **Backups contain request text and staff password hashes**: mode 600,
  encrypted storage, defined retention. Scheduling and off-site retention
  belong to the hosting platform and are not configured yet.

Test code may disable triggers only through `server/test/helpers/database-triggers.js`.
That helper refuses to run on any database other than `malaz_migration_rehearsal`.

## Tracking codes are bearer credentials

Anyone who has a code can see the status of that request, but no personal
details: the public response contains only status, times and the pickup
center. To limit exposure:

- **Server:**
  - stores only an HMAC digest of each code;
  - looks codes up with constant-time comparison;
  - rate-limits lookups per visitor;
  - takes codes in a POST body, never in a URL, so they don't reach proxy or
    access logs;
  - redacts them from the API logs.
- **Browser:**
  - keeps a code only after the server confirms the request, and deletes the
    request text at that point;
  - removes it after 7 days or when the citizen presses
    **حذف الكود من هذا الجهاز**;
  - tells the citizen to treat it like a password and to delete it on a
    shared device.
- **Service worker:** never caches tracking, request, auth, admin or
  dashboard responses, nor any response marked `no-store` or `private`.
