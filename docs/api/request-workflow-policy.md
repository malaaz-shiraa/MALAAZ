# Request workflow authorization policy

## Approved behavior

Request reads are organization scoped through the request's currently assigned center. Platform administrators can read all requests; active NGO memberships can read only requests whose center belongs to one of their active organizations. Changing a URL cannot expand this scope.

The approved lifecycle transitions remain:

- `new` to `in_review`, `rejected`, or `cancelled`;
- `in_review` to `delivered`, `rejected`, or `cancelled`;
- `delivered`, `rejected`, and `cancelled` are terminal for NGO staff. A platform administrator may explicitly reopen them to `in_review`, with a mandatory audit reason.

Reasons are mandatory for rejection and cancellation. AI assessments remain immutable, and any future staff priority decision must append a priority override.

## Current permission matrix

| Capability                           | platform_admin | ngo_admin         | ngo_operator      | ngo_viewer        | Status                             |
| ------------------------------------ | -------------- | ----------------- | ----------------- | ----------------- | ---------------------------------- |
| Read requests                        | Global         | Own organizations | Own organizations | Own organizations | Enabled                            |
| Accept (`new` to `in_review`)        | Global         | Own organization  | Own organization  | Disabled          | Enabled                            |
| Deliver (`in_review` to `delivered`) | Global         | Own organization  | Own organization  | Disabled          | Enabled                            |
| Reject                               | Global         | Own organization  | Own organization  | Disabled          | Enabled; reason required           |
| Cancel                               | Global         | Own organization  | Disabled          | Disabled          | Enabled; reason required           |
| Reopen terminal to `in_review`       | Global         | Disabled          | Disabled          | Disabled          | Enabled; reason required           |
| Reassign `new` or `in_review`        | Global         | Same organization | Disabled          | Disabled          | Active aid centers only            |
| Priority override                    | Global         | Own organization  | Disabled          | Disabled          | Append-only                        |
| Manage center ownership              | Enabled        | Disabled          | Disabled          | Disabled          | Platform administration only       |
| Change center operational status     | Enabled        | Proposed: own     | Proposed: none    | Disabled          | Gated; see center-status-policy.md |

All mutations require an authenticated active staff session and CSRF proof. The backend derives the tenant from the request's current center and checks the actor's role for that exact organization. Status, assignment, and priority changes append their matching history in the same serializable transaction. The UI capability list is advisory only; server authorization remains authoritative.

## Decisions still required

1. Whether an initial unassigned-request intake workflow is needed in a future version (current citizen submissions always select an eligible center).
2. Whether NGO administrators or operators may change the operational status of centers their organization owns (currently platform administrators only).
3. Whether status and assignment history should receive database-level immutability triggers in addition to the append-only application API.
