// POLICY GATE — center operational status authorization.
//
// Proposed policy (NOT yet approved; see docs/api/center-status-policy.md):
//   platform_admin: any center
//   ngo_admin:      only centers explicitly owned (organization_id) by an
//                   organization in which they hold an active ngo_admin
//                   membership
//   ngo_operator, ngo_viewer: never
//
// Until the business approves it, this flag stays false and the live route
// (`PATCH /api/v1/admin/centers/:id/status`) remains platform-admin only via
// its router-level `platform:admin` permission. Flipping the flag alone does
// not expose anything: an NGO route must also be added (see the doc).
export const NGO_ADMIN_CENTER_STATUS_APPROVED = false;

export function canChangeCenterStatus(
  actor,
  center,
  { ngoAdminApproved = NGO_ADMIN_CENTER_STATUS_APPROVED } = {},
) {
  if (!actor || !center) return false;
  if (actor.platformAdmin) return true;
  if (!ngoAdminApproved) return false;
  // Ownership is only the explicit organization id; never inferred from
  // managed_by, names or location.
  if (!center.organizationId) return false;
  return (actor.organizations ?? []).some(
    (membership) =>
      membership.id === center.organizationId &&
      membership.role === 'ngo_admin',
  );
}
