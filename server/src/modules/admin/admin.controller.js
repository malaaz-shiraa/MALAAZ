export function createAdminController(service) {
  const actor = (request) => request.auth;
  return {
    async listOrganizations(request, response) {
      response.json({
        success: true,
        ...(await service.listOrganizations(request.validated.query)),
      });
    },
    async getOrganization(request, response) {
      response.json({
        success: true,
        data: await service.getOrganization(request.validated.params.id),
      });
    },
    async createOrganization(request, response) {
      response.status(201).json({
        success: true,
        data: await service.createOrganization(
          request.validated.body,
          actor(request),
        ),
      });
    },
    async updateOrganization(request, response) {
      response.json({
        success: true,
        data: await service.updateOrganization(
          request.validated.params.id,
          request.validated.body,
          actor(request),
        ),
      });
    },
    async activateOrganization(request, response) {
      response.json({
        success: true,
        data: await service.setOrganizationActive(
          request.validated.params.id,
          request.validated.body.active,
          actor(request),
        ),
      });
    },
    async listStaff(request, response) {
      response.json({
        success: true,
        ...(await service.listStaff(request.validated.query)),
      });
    },
    async getStaff(request, response) {
      response.json({
        success: true,
        data: await service.getStaff(request.validated.params.id),
      });
    },
    async createStaff(request, response) {
      response.status(201).json({
        success: true,
        data: await service.createStaff(request.validated.body, actor(request)),
      });
    },
    async activateStaff(request, response) {
      response.json({
        success: true,
        data: await service.setStaffActive(
          request.validated.params.id,
          request.validated.body.active,
          actor(request),
        ),
      });
    },
    async revokeSessions(request, response) {
      response.json({
        success: true,
        data: await service.revokeSessions(
          request.validated.params.id,
          actor(request),
        ),
      });
    },
    async createMembership(request, response) {
      response.status(201).json({
        success: true,
        data: await service.createMembership(
          request.validated.params.id,
          request.validated.body,
          actor(request),
        ),
      });
    },
    async updateMembership(request, response) {
      response.json({
        success: true,
        data: await service.updateMembership(
          request.validated.params.id,
          request.validated.params.membershipId,
          request.validated.body,
          actor(request),
        ),
      });
    },
    async deactivateMembership(request, response) {
      response.json({
        success: true,
        data: await service.deactivateMembership(
          request.validated.params.id,
          request.validated.params.membershipId,
          actor(request),
        ),
      });
    },
  };
}
