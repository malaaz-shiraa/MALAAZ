# Request workflow authorization policy

## Approved behavior

Request reads are organization scoped through the request's currently assigned center. Platform administrators can read all requests; active NGO memberships can read only requests whose center belongs to one of their active organizations. Changing a URL cannot expand this scope.

The approved lifecycle transitions remain:

- `new` to `in_review`, `rejected`, or `cancelled`;
- `in_review` to `delivered`, `rejected`, or `cancelled`;
- `delivered`, `rejected`, and `cancelled` are terminal unless an independently approved privileged reopening policy is added.

Reasons are mandatory for rejection and cancellation. AI assessments remain immutable, and any future staff priority decision must append a priority override.

## Current permission matrix

| Capability                          | platform_admin | ngo_admin         | ngo_operator      | ngo_viewer        | Status                                          |
| ----------------------------------- | -------------- | ----------------- | ----------------- | ----------------- | ----------------------------------------------- |
| Read requests                       | Global         | Own organizations | Own organizations | Own organizations | Enabled                                         |
| Accept (`new` to `in_review`)       | Disabled       | Disabled          | Disabled          | Disabled          | Role policy missing                             |
| General status change               | Disabled       | Disabled          | Disabled          | Disabled          | Role policy missing                             |
| Reject or cancel                    | Disabled       | Disabled          | Disabled          | Disabled          | Role policy missing                             |
| Reopen terminal request             | Disabled       | Disabled          | Disabled          | Disabled          | Target state and role policy missing            |
| Assign or reassign existing request | Disabled       | Disabled          | Disabled          | Disabled          | Eligible request states and role policy missing |
| Priority override                   | Disabled       | Disabled          | Disabled          | Disabled          | Role policy missing                             |
| Manage center ownership             | Enabled        | Disabled          | Disabled          | Disabled          | Platform administration only                    |

The backend returns `WORKFLOW_POLICY_PENDING` before any request mutation executes. The dashboard therefore does not render workflow action controls. Existing transactional domain functions remain in place but cannot be reached without a future reviewed authorization policy.

## Decisions still required

1. Whether NGO admins, operators, or both may accept, reject, cancel, deliver, reassign, and override priority.
2. Whether platform administrators should perform humanitarian operations or only platform administration.
3. Which non-delivered states permit reassignment; delivered-request reassignment remains explicitly unresolved.
4. Reopening target state and the privileged role allowed to reopen.
5. Whether reassignment must stay within the current organization or may transfer ownership between organizations, and who approves such a transfer.
