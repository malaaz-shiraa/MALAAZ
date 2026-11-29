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
    async changeStatus(request, response) {
      response.json({
        success: true,
        data: await service.changeStatus({
          centerId: request.validated.params.id,
          status: request.validated.body.status,
          note: request.validated.body.note,
          actor: request.auth,
        }),
      });
    },
  };
}
