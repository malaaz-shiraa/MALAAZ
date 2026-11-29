# Staff authentication and tenancy

## Architecture

Staff credentials remain on `staff_users`; passwords use Argon2id (64 MiB, three iterations, parallelism one). A random 256-bit opaque session identifier is stored only as a SHA-256 digest in `staff_sessions`. The browser receives it in an HttpOnly, SameSite=Strict cookie (`Secure` in production). Sessions expire after eight hours and logout revokes the server record. Password changes revoke all sessions.

State-changing staff requests require a separate random CSRF token in a readable SameSite cookie, the matching `X-CSRF-Token` header, and the matching server-side digest. Login is rate-limited and uses a generic failure response.

## Organization isolation

`staff_memberships` links staff to an organization and role. `centers.organization_id` is the explicit tenant boundary; requests inherit scope only through their assigned center. Imported centers remain unassigned because `managed_by` is not an approved identifier. NGO users therefore cannot see unassigned or other-organization requests. Platform administrators have explicit global scope.

| Effective role   | Dashboard         | Requests          | Staff administration       | Platform administration | Workflow mutations         |
| ---------------- | ----------------- | ----------------- | -------------------------- | ----------------------- | -------------------------- |
| `platform_admin` | Global read       | Global read       | Future                     | Yes                     | Global approved actions    |
| `ngo_admin`      | Organization read | Organization read | Future protected operation | No                      | Organization admin actions |
| `ngo_operator`   | Organization read | Organization read | No                         | No                      | Accept, deliver, reject    |
| `ngo_viewer`     | Organization read | Organization read | No                         | No                      | No                         |

Authentication and authorization are separate. React role checks are only presentation; middleware and repository predicates enforce access.

## Bootstrap and lifecycle

There is no public registration or default credential. From a private interactive terminal, run:

```sh
npm run staff:bootstrap --workspace server -- <username> "<display name>"
```

The script hides password input, requires a matching confirmation and a non-empty value, refuses to create a second platform administrator, and never prints the password. Passwords are preserved exactly as entered and have no length or character-category rule. Deactivation is a database-backed administrative concern; an inactive user cannot establish or use sessions. A protected staff-provisioning API is deliberately deferred.

## Remaining decisions

- Which organizations own the 12 imported aid centers, and who may assign them.
- Exact request workflow permissions for NGO admins and operators.
- Password rotation policy; password complexity is intentionally not enforced.
- Session concurrency and organization-switching UX for multi-membership users.
- Audit events for login, logout, and failed login attempts; administrative changes are already audited.

## Administrative controls

Platform-wide organization and staff endpoints require `platform:admin` on the server and CSRF proof for every mutation. Staff creation can assign only NGO membership roles and cannot grant `platform_admin`. Disabling an account, changing a membership, deactivating a membership, or explicitly revoking sessions invalidates active sessions. Administrative changes and their actor are recorded transactionally in the immutable application audit log; authentication-attempt auditing remains future work.

### Recover an existing platform administrator

Run the interactive recovery command from a trusted local terminal:

```sh
npm run staff:reset-password --workspace server -- <existing-username>
```

The command accepts passwords only from a hidden TTY prompt, requires a non-empty
value and exact confirmation, and does not trim or impose length or character
category rules. It never reactivates an inactive account, revokes all active
sessions, and appends an immutable administrative audit event. Never pass the
password as a command argument or place it in an environment file.
