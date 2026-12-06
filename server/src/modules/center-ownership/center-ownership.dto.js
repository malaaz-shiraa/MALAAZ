import { isCenterAvailableForRecommendations } from '../centers/center-eligibility.js';

const organizationSummary = (organization) =>
  organization
    ? {
        id: organization.id,
        name: organization.name,
        isActive: organization.isActive,
      }
    : null;
export const centerOwnershipListDto = (center) => ({
  id: center.id,
  name: center.name,
  type: center.centerType,
  governorate: center.governorate,
  city: center.city,
  operationalStatus: center.operationalStatus,
  verificationStatus: center.verificationStatus ?? 'awaiting_verification',
  supportedNeedTypes: center.supportedNeedTypes ?? [],
  isDemonstration: center.isDemonstration ?? false,
  availableForRecommendations: isCenterAvailableForRecommendations(center),
  organization: organizationSummary(center.organization),
});
// Full record for the platform administrator (center management).
export const centerDetailsDto = (center) => ({
  latitude: Number(center.latitude),
  longitude: Number(center.longitude),
  phone: center.phoneRaw,
  phonePublic: center.phonePublic,
  managedBy: center.managedBy,
  source: center.source,
  verificationNote: center.verificationNote ?? null,
  verificationUpdatedAt: center.verificationUpdatedAt
    ? center.verificationUpdatedAt.toISOString()
    : null,
  createdAt: center.createdAt.toISOString(),
  updatedAt: center.updatedAt.toISOString(),
});
export const centerOwnershipHistoryDto = (item) => ({
  id: item.id,
  previousOrganization: organizationSummary(item.previousOrganization),
  newOrganization: organizationSummary(item.newOrganization),
  reason: item.reason,
  createdAt: item.createdAt.toISOString(),
  changedBy: {
    id: item.changedByStaff.id,
    displayName: item.changedByStaff.displayName,
  },
});
export const centerStatusHistoryDto = (item) => ({
  id: item.id,
  fromStatus: item.fromStatus,
  toStatus: item.toStatus,
  note: item.statusNote,
  actorType: item.actorType,
  createdAt: item.createdAt.toISOString(),
  changedBy: item.changedByStaff
    ? {
        id: item.changedByStaff.id,
        displayName: item.changedByStaff.displayName,
      }
    : null,
});
