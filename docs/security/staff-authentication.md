# Staff authentication and tenancy

## Architecture

Staff credentials remain on `staff_users`; passwords use Argon2id (64 MiB, three iterations, parallelism one). A random 256-bit opaque session identifier is stored only as a SHA-256 digest in `staff_sessions`. The browser receives it in an HttpOnly, SameSite=Strict cookie (`Secure` in production). Sessions expire after eight hours and logout revokes the server record. Password changes revoke all sessions.

State-changing staff requests require a separate random CSRF token in a readable SameSite cookie, the matching `X-CSRF-Token` header, and the matching server-side digest. Login is rate-limited and uses a generic failure response.

## Organization isolation

`staff_memberships` links staff to an organization and role. `centers.organization_id` is the explicit tenant boundary; requests inherit scope only through their assigned center. Imported centers remain unassigned because `managed_by` is not an approved identifier. NGO users therefore cannot see unassigned or other-organization requests. Platform administrators have explicit global scope.

| Effective role   | Dashboard         | Requests          | Staff administration       | Platform administration | Workflow mutations      |
| ---------------- | ----------------- | ----------------- | -------------------------- | ----------------------- | ----------------------- |
| `platform_admin` | Global read       | Global read       | Future                     | Yes                     | Disabled pending policy |
| `ngo_admin`      | Organization read | Organization read | Future protected operation | No                      | Disabled pending policy |
| `ngo_operator`   | Organization read | Organization read | No                         | No                      | Disabled pending policy |
| `ngo_viewer`     | Organization read | Organization read | No                         | No                      | No                      |

Authentication and authorization are separate. React role checks are only presentation; middleware and repository predicates enforce access.

## Bootstrap and lifecycle

There is no public registration or default credential. From a private interactive terminal, run:

```sh
npm run staff:bootstrap --workspace server -- <username> "<display name>"
```

The script hides password input, requires at least 12 characters, refuses to create a second platform administrator, and never prints the password. Deactivation is a database-backed administrative concern; an inactive user cannot establish or use sessions. A protected staff-provisioning API is deliberately deferred.

## Remaining decisions

- Which organizations own the 12 imported aid centers, and who may assign them.
- Exact request workflow permissions for NGO admins and operators.
- Password complexity/rotation beyond the approved minimum length.
- Session concurrency and organization-switching UX for multi-membership users.
- Audit events for login, logout, and failed login attempts; administrative changes are already audited.

## Administrative controls

Platform-wide organization and staff endpoints require `platform:admin` on the server and CSRF proof for every mutation. Staff creation can assign only NGO membership roles and cannot grant `platform_admin`. Disabling an account, changing a membership, deactivating a membership, or explicitly revoking sessions invalidates active sessions. Administrative changes and their actor are recorded transactionally in the immutable application audit log; authentication-attempt auditing remains future work.
