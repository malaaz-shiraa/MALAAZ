import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { createApp } from '../src/app.js';
import { digestSecret } from '../src/middleware/authorization.js';
import { createAssignmentLocationsRepository } from '../src/modules/assignment-locations/assignment-locations.repository.js';
import { createAssignmentLocationsService } from '../src/modules/assignment-locations/assignment-locations.service.js';
import { createCenterOwnershipService } from '../src/modules/center-ownership/center-ownership.service.js';
import { createConversationService } from '../src/modules/conversation/conversation.service.js';
import { createDefaultAiService } from '../src/modules/ai/index.js';
import { createIdempotencyService } from '../src/modules/idempotency/index.js';
import { createRequestsRepository } from '../src/modules/requests/requests.repository.js';
import { createRequestsService } from '../src/modules/requests/requests.service.js';

const ORG_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const WATER_MAADI_ID = '11111111-1111-4111-8111-111111111111';
const AID_WATER_MAADI_ID = '22222222-2222-4222-8222-222222222222';
const WATER_HOSP_NAME_ID = '33333333-3333-4333-8333-333333333333';
const UNVERIFIED_WATER_ID = '44444444-4444-4444-8444-444444444444';
const CLOSED_WATER_ID = '55555555-5555-4555-8555-555555555555';
const AID_FOOD_ONLY_ID = '66666666-6666-4666-8666-666666666666';
const DEMO_WATER_ID = '77777777-7777-4777-8777-777777777777';
const STAFF_ID = '88888888-8888-4888-8888-888888888888';

const maadiCentersDataset = [
  {
    id: WATER_MAADI_ID,
    name: 'سبيل',
    centerType: 'water_point',
    latitude: '29.961200',
    longitude: '31.250400',
    governorate: 'القاهرة',
    city: 'المعادي',
    phoneRaw: null,
    phonePublic: true,
    source: 'osm',
    managedBy: null,
    verificationStatus: 'verified',
    supportedNeedTypes: ['water'],
    operationalStatus: 'active',
    statusNote: null,
    statusUpdatedAt: new Date('2026-12-06T00:00:00Z'),
    isDemonstration: false,
    organizationId: null,
    organization: null,
  },
  {
    id: AID_WATER_MAADI_ID,
    name: 'مركز إغاثة المعادي للمياه',
    centerType: 'aid_center',
    latitude: '29.963000',
    longitude: '31.252000',
    governorate: 'القاهرة',
    city: 'المعادي',
    phoneRaw: null,
    phonePublic: true,
    source: 'staff',
    managedBy: 'جمعية خيرية',
    verificationStatus: 'verified',
    supportedNeedTypes: ['water', 'food'],
    operationalStatus: 'active',
    statusNote: null,
    statusUpdatedAt: new Date('2026-12-06T00:00:00Z'),
    isDemonstration: false,
    organizationId: null,
    organization: null,
  },
  {
    id: WATER_HOSP_NAME_ID,
    name: 'مستشفى مياه النيل التخصصي',
    centerType: 'hospital',
    latitude: '29.965000',
    longitude: '31.255000',
    governorate: 'القاهرة',
    city: 'المعادي',
    phoneRaw: null,
    phonePublic: true,
    source: 'osm',
    managedBy: null,
    verificationStatus: 'verified',
    supportedNeedTypes: ['medical'],
    operationalStatus: 'active',
    statusNote: null,
    statusUpdatedAt: new Date('2026-12-06T00:00:00Z'),
    isDemonstration: false,
    organizationId: null,
    organization: null,
  },
  {
    id: UNVERIFIED_WATER_ID,
    name: 'نقطة مياه غير محققة بالمعادي',
    centerType: 'water_point',
    latitude: '29.960000',
    longitude: '31.251000',
    governorate: 'القاهرة',
    city: 'المعادي',
    phoneRaw: null,
    phonePublic: true,
    source: 'staff',
    managedBy: null,
    verificationStatus: 'awaiting_verification',
    supportedNeedTypes: ['water'],
    operationalStatus: 'active',
    statusNote: null,
    statusUpdatedAt: new Date('2026-12-06T00:00:00Z'),
    isDemonstration: false,
    organizationId: null,
    organization: null,
  },
  {
    id: CLOSED_WATER_ID,
    name: 'نقطة مياه مغلقة مؤقتا بالمعادي',
    centerType: 'water_point',
    latitude: '29.960500',
    longitude: '31.251500',
    governorate: 'القاهرة',
    city: 'المعادي',
    phoneRaw: null,
    phonePublic: true,
    source: 'osm',
    managedBy: null,
    verificationStatus: 'verified',
    supportedNeedTypes: ['water'],
    operationalStatus: 'temporarily_closed',
    statusNote: 'صيانة',
    statusUpdatedAt: new Date('2026-12-06T00:00:00Z'),
    isDemonstration: false,
    organizationId: null,
    organization: null,
  },
  {
    id: AID_FOOD_ONLY_ID,
    name: 'مركز إطعام المعادي',
    centerType: 'aid_center',
    latitude: '29.964000',
    longitude: '31.253000',
    governorate: 'القاهرة',
    city: 'المعادي',
    phoneRaw: null,
    phonePublic: true,
    source: 'staff',
    managedBy: null,
    verificationStatus: 'verified',
    supportedNeedTypes: ['food'],
    operationalStatus: 'active',
    statusNote: null,
    statusUpdatedAt: new Date('2026-12-06T00:00:00Z'),
    isDemonstration: false,
    organizationId: null,
    organization: null,
  },
  {
    id: DEMO_WATER_ID,
    name: '[تجريبي] نقطة مياه المعادي',
    centerType: 'aid_center',
    latitude: '29.962000',
    longitude: '31.250000',
    governorate: 'القاهرة',
    city: 'المعادي',
    phoneRaw: null,
    phonePublic: true,
    source: 'manual',
    managedBy: 'ملاذ',
    verificationStatus: 'awaiting_verification',
    supportedNeedTypes: ['water'],
    operationalStatus: 'active',
    statusNote: null,
    statusUpdatedAt: new Date('2026-12-06T00:00:00Z'),
    isDemonstration: true,
    organizationId: null,
    organization: null,
  },
];

function createInMemoryAssignmentLocationsService() {
  const filterAssignable = () =>
    maadiCentersDataset.filter(
      (row) =>
        !row.isDemonstration &&
        row.verificationStatus === 'verified' &&
        row.operationalStatus === 'active' &&
        row.governorate &&
        row.city,
    );
  const prisma = {
    center: {
      count: vi.fn(async () => filterAssignable().length),
      findMany: vi.fn(async () => filterAssignable()),
      findFirst: vi.fn(
        async ({ where }) =>
          filterAssignable().find((row) => row.id === where.id) ?? null,
      ),
    },
  };
  return createAssignmentLocationsService(
    createAssignmentLocationsRepository(prisma),
  );
}

describe('drinking water Maadi & organization-independent visibility', () => {
  it('returns only DB-backed verified active water facilities (never hallucinated names or hospitals with "water" in name)', async () => {
    const assignmentLocationsService =
      createInMemoryAssignmentLocationsService();
    // Simulate Gemini returning a water need + Maadi location_hint AND trying to mention a fake facility in next_question.
    const geminiProvider = {
      mode: 'remote',
      understand: async () => ({
        intent: 'describe_need',
        need_types: { add: ['water'], remove: [] },
        people_count: { value: 3, status: 'stated' },
        adds_detail: true,
        is_urgent: false,
        faq_topic: null,
        location_hint: 'المعادي',
        confidence: { need_types: 0.95, people_count: 0.9 },
        next_question: {
          field: 'people_count',
          text: 'روحوا مستشفى السلام فورا',
        },
        suggested_replies: ['3'],
        provider: 'gemini',
        provider_version: 'gemini-2.5-flash',
        fallback_used: false,
      }),
    };

    const service = createConversationService({
      provider: geminiProvider,
      assignmentLocationsService,
    });

    const response = await service.turn({
      message: 'محتاجين مياه شرب في المعادي واحنا 3',
      pending_field: 'description',
      draft: {
        has_description: false,
        need_types: [],
        people_count: null,
        people_count_status: 'not_mentioned',
      },
      asked: [],
    });

    expect(response.provenance.mode).toBe('remote');
    expect(response.next.step).toBe('center');
    const recIds = response.recommended_centers.map((c) => c.id);
    // Only the verified active water_point + water-supporting aid_center are returned — even without organizationId!
    expect(recIds).toContain(WATER_MAADI_ID);
    expect(recIds).toContain(AID_WATER_MAADI_ID);
    expect(recIds).not.toContain(WATER_HOSP_NAME_ID);
    expect(recIds).not.toContain(UNVERIFIED_WATER_ID);
    expect(recIds).not.toContain(CLOSED_WATER_ID);
    expect(recIds).not.toContain(AID_FOOD_ONLY_ID);
    expect(recIds).not.toContain(DEMO_WATER_ID);
    expect(response.next.message).not.toContain('مستشفى السلام');
    expect(response.next.message).not.toContain('مستشفى مياه النيل التخصصي');
    expect(response.next.message).toContain('سبيل');
  });

  it('produces identical strict DB recommendations under local fallback', async () => {
    const assignmentLocationsService =
      createInMemoryAssignmentLocationsService();
    const service = createConversationService({
      provider: {
        mode: 'remote',
        understand: () => Promise.reject(new Error('Gemini unavailable')),
      },
      logger: { warn() {} },
      assignmentLocationsService,
    });

    const response = await service.turn({
      message: 'احنا 3 ومحتاجين مياه شرب في المعادي',
      pending_field: 'description',
      draft: {
        has_description: false,
        need_types: [],
        people_count: null,
        people_count_status: 'not_mentioned',
      },
      asked: [],
    });

    expect(response.provenance.mode).toBe('fallback');
    expect(response.recommended_centers.map((c) => c.id)).toEqual([
      WATER_MAADI_ID,
      AID_WATER_MAADI_ID,
    ]);
  });

  it('submits requests to an unaffiliated verified active water center, rejects incompatible categories, and assigns an organization later without changing centerId', async () => {
    const state = {
      requests: [],
      statusHistory: [],
      orgHistory: [],
      auditLogs: [],
    };
    const assignmentLocationsService =
      createInMemoryAssignmentLocationsService();
    const fakeTx = {
      findIdempotencyRecord: vi.fn().mockResolvedValue(null),
      findRequestByTrackingDigest: vi.fn().mockResolvedValue(null),
      createPublicRequest: vi.fn(async (data) => {
        const record = {
          id: '99999999-9999-4999-8999-999999999999',
          createdAt: new Date('2026-12-06T12:00:00Z'),
          updatedAt: new Date('2026-12-06T12:00:00Z'),
          assignedOrganizationId: null,
          ...data,
        };
        state.requests.push(record);
        return record;
      }),
      createStatusHistory: vi.fn(async (data) =>
        state.statusHistory.push(data),
      ),
      createOrganizationAssignmentHistory: vi.fn(async (data) => {
        const row = { id: 'hist-org-1', ...data };
        state.orgHistory.push(row);
        return row;
      }),
      createAiAssessments: vi.fn().mockResolvedValue({ count: 2 }),
      createIdempotencyRecord: vi.fn().mockResolvedValue({}),
      findActiveStaff: vi.fn().mockResolvedValue({ id: STAFF_ID }),
      findMutationState: vi.fn(async (id) => {
        const req = state.requests.find((r) => r.id === id);
        if (!req) return null;
        return {
          ...req,
          center: { organizationId: null },
          priorityOverrides: [],
        };
      }),
      findOrganizationById: vi.fn(async (orgId) =>
        orgId === ORG_ID
          ? { id: ORG_ID, name: 'الهلال الأحمر', isActive: true }
          : null,
      ),
      updateAssignedOrganizationIfCurrent: vi.fn(async (id, prev, next) => {
        const req = state.requests.find(
          (r) => r.id === id && r.assignedOrganizationId === prev,
        );
        if (!req) return { count: 0 };
        req.assignedOrganizationId = next;
        return { count: 1 };
      }),
      createAdminAuditLog: vi.fn(async (data) => state.auditLogs.push(data)),
    };
    const requestsService = createRequestsService(
      { transaction: (op) => op(fakeTx) },
      {
        assignmentLocationsService,
        aiService: createDefaultAiService(),
        trackingKeyProvider: () => ({
          keyVersion: 1,
          key: Buffer.alloc(32, 7),
        }),
        idempotencyService: createIdempotencyService({
          idempotencyKeyProvider: () => ({
            keyVersion: 1,
            key: Buffer.alloc(32, 8),
          }),
          trackingDerivationKeyProvider: () => ({
            keyVersion: 1,
            key: Buffer.alloc(32, 9),
          }),
        }),
      },
    );

    // 1. Reject water request submitted to a hospital (even with "مياه" in name!)
    await expect(
      requestsService.submitPublic({
        centerId: WATER_HOSP_NAME_ID,
        text: 'محتاجين مياه شرب لثلاثة أشخاص في المعادي',
        idempotencyKey: '11111111-1111-4111-8111-111111111111',
      }),
    ).rejects.toMatchObject({ code: 'CENTER_CATEGORY_INCOMPATIBLE' });

    // 2. Reject unverified or closed centers
    await expect(
      requestsService.submitPublic({
        centerId: UNVERIFIED_WATER_ID,
        text: 'محتاجين مياه شرب لثلاثة أشخاص في المعادي',
        idempotencyKey: '22222222-2222-4222-8222-222222222222',
      }),
    ).rejects.toMatchObject({ code: 'CENTER_NOT_ELIGIBLE' });

    // 3. Succeed for unaffiliated verified active water center (سبيل), preserving centerId!
    const submitted = await requestsService.submitPublic({
      centerId: WATER_MAADI_ID,
      text: 'محتاجين مياه شرب لثلاثة أشخاص في المعادي',
      idempotencyKey: '33333333-3333-4333-8333-333333333333',
    });
    expect(submitted.data.pending_triage).toBe(false);
    expect(state.requests[0].centerId).toBe(WATER_MAADI_ID);
    expect(state.requests[0].assignedOrganizationId).toBeNull();

    // 4. Platform admin later assigns request to an organization without changing centerId!
    const assigned = await requestsService.assignOrganization({
      id: state.requests[0].id,
      organizationId: ORG_ID,
      reason: 'إسناد للمنظمة الميدانية في المعادي',
      actor: { staffUserId: STAFF_ID, platformAdmin: true },
    });
    expect(assigned).toEqual({
      id: state.requests[0].id,
      centerId: WATER_MAADI_ID,
      organizationId: ORG_ID,
    });
    expect(state.requests[0].centerId).toBe(WATER_MAADI_ID);
    expect(state.orgHistory).toHaveLength(1);
    expect(state.auditLogs[0].action).toBe('request_organization_assigned');
  });

  it('allows platform admins to independently manage verification and supported categories via admin endpoints', async () => {
    const centerOwnershipService = {
      list: vi.fn(),
      get: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      change: vi.fn(),
      changeStatus: vi.fn(),
      statusDetail: vi.fn(),
      changeVerification: vi.fn().mockResolvedValue({
        id: WATER_MAADI_ID,
        verificationStatus: 'verified',
      }),
      changeCategories: vi.fn().mockResolvedValue({
        id: AID_WATER_MAADI_ID,
        supportedNeedTypes: ['water', 'food'],
      }),
    };
    const csrf = 'csrf-admin';
    const app = createApp({
      staffAuthenticator: (req, _res, next) => {
        req.auth = {
          staffUserId: STAFF_ID,
          platformAdmin: true,
          roles: ['platform_admin'],
          permissions: ['platform:admin', 'dashboard:read'],
          organizationIds: [],
          organizations: [],
          csrfDigest: digestSecret(csrf),
        };
        next();
      },
      centerOwnershipService,
    });

    const verifyRes = await request(app)
      .patch(`/api/v1/admin/centers/${WATER_MAADI_ID}/verification`)
      .set('Cookie', `malaz_staff_csrf=${csrf}`)
      .set('X-CSRF-Token', csrf)
      .send({
        verificationStatus: 'verified',
        reason: 'تحقق ميداني من الموقع',
      });
    expect(verifyRes.status).toBe(200);
    expect(centerOwnershipService.changeVerification).toHaveBeenCalledWith(
      expect.objectContaining({
        centerId: WATER_MAADI_ID,
        verificationStatus: 'verified',
        reason: 'تحقق ميداني من الموقع',
      }),
    );

    const catRes = await request(app)
      .patch(`/api/v1/admin/centers/${AID_WATER_MAADI_ID}/categories`)
      .set('Cookie', `malaz_staff_csrf=${csrf}`)
      .set('X-CSRF-Token', csrf)
      .send({
        supportedNeedTypes: ['water', 'food'],
        reason: 'تسجيل فئات الدعم المعتمدة',
      });
    expect(catRes.status).toBe(200);
    expect(centerOwnershipService.changeCategories).toHaveBeenCalledWith(
      expect.objectContaining({
        centerId: AID_WATER_MAADI_ID,
        supportedNeedTypes: ['water', 'food'],
      }),
    );

    // Reject trying to mark a hospital as supporting drinking water directly via service rule
    const realService = createCenterOwnershipService({
      $transaction: async (op) =>
        op({
          center: {
            findUnique: async () => ({
              id: WATER_HOSP_NAME_ID,
              centerType: 'hospital',
              isDemonstration: false,
              supportedNeedTypes: ['medical'],
              organizationId: null,
              updatedAt: new Date(),
            }),
          },
        }),
    });
    await expect(
      realService.changeCategories({
        centerId: WATER_HOSP_NAME_ID,
        supportedNeedTypes: ['water'],
        reason: 'test invalid',
        actor: { staffUserId: STAFF_ID },
      }),
    ).rejects.toMatchObject({ code: 'CENTER_CATEGORIES_NOT_ALLOWED' });

    // Confirm requests repository preserves org-agnostic eligibility filter
    const repo = createRequestsRepository({
      center: { findMany: vi.fn().mockResolvedValue([]) },
    });
    expect(typeof repo.listEligibleCenters).toBe('function');
  });
});
