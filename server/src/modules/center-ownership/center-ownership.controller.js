export function createCenterOwnershipController(service) {
  return {
    async list(request, response) {
      response.json({
        success: true,
        ...(await service.list(request.validated.query)),
      });
    },
    async get(request, response) {
      response.json({
        success: true,
        data: await service.get(request.validated.params.id),
      });
    },
    async create(request, response) {
      response.status(201).json({
        success: true,
        data: await service.create(request.validated.body, request.auth),
      });
    },
    async update(request, response) {
      response.json({
        success: true,
        data: await service.update(
          request.validated.params.id,
          request.validated.body,
          request.auth,
        ),
      });
    },
    async change(request, response) {
      response.json({
        success: true,
        data: await service.change({
          centerId: request.validated.params.id,
          organizationId: request.validated.body.organizationId,
          reason: request.validated.body.reason,
          actor: request.auth,
        }),
      });
    },
    // Platform administration route: responds with the admin center view.
    async changeStatus(request, response) {
      const centerId = request.validated.params.id;
      await service.changeStatus({
        centerId,
        status: request.validated.body.status,
        expectedStatus: request.validated.body.expectedStatus,
        reason: request.validated.body.reason,
        actor: request.auth,
      });
      response.json({ success: true, data: await service.get(centerId) });
    },
    async changeVerification(request, response) {
      const centerId = request.validated.params.id;
      const data = await service.changeVerification({
        centerId,
        verificationStatus: request.validated.body.verificationStatus,
        expectedUpdatedAt: request.validated.body.expectedUpdatedAt,
        reason: request.validated.body.reason,
        actor: request.auth,
      });
      response.json({ success: true, data });
    },
    async changeCategories(request, response) {
      const centerId = request.validated.params.id;
      const data = await service.changeCategories({
        centerId,
        supportedNeedTypes: request.validated.body.supportedNeedTypes,
        expectedUpdatedAt: request.validated.body.expectedUpdatedAt,
        reason: request.validated.body.reason,
        actor: request.auth,
      });
      response.json({ success: true, data });
    },
    // Staff route: responds only with the scoped status view.
    async statusDetail(request, response) {
      response.json({
        success: true,
        data: await service.statusDetail(
          request.validated.params.id,
          request.auth,
        ),
      });
    },
    async changeOwnStatus(request, response) {
      const centerId = request.validated.params.id;
      await service.changeStatus({
        centerId,
        status: request.validated.body.status,
        expectedStatus: request.validated.body.expectedStatus,
        reason: request.validated.body.reason,
        actor: request.auth,
      });
      response.json({
        success: true,
        data: await service.statusDetail(centerId, request.auth),
      });
    },
  };
}
