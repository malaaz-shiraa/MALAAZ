// Center operational status authorization (approved; see
// docs/api/center-status-policy.md):
//   platform_admin: any center
//   ngo_admin:      only centers explicitly owned (organization_id) by an
//                   organization in which they hold an active ngo_admin
//                   membership
//   ngo_operator, ngo_viewer: never
export const NGO_ADMIN_CENTER_STATUS_APPROVED = true;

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
