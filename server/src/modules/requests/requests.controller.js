export function createRequestsController(service) {
  const actor = (request) => request.auth;
  return {
    async submitPublic(request, response) {
      const result = await service.submitPublic({
        centerId: request.validated.body.center_id,
        text: request.validated.body.text,
        idempotencyKey: request.validated.headers['idempotency-key'],
      });
      response.set('Idempotency-Replayed', String(result.replayed));
      response
        .status(result.replayed ? 200 : 201)
        .json({ success: true, data: result.data });
    },
    async list(request, response) {
      const result = await service.list(
        request.validated.query,
        actor(request),
      );
      response.json({ success: true, ...result });
    },
    async get(request, response) {
      const data = await service.get(
        request.validated.params.id,
        actor(request),
      );
      response.json({ success: true, data });
    },
    async listEligibleCenters(request, response) {
      const data = await service.listEligibleCenters(
        request.validated.params.id,
        actor(request),
      );
      response.json({ success: true, data });
    },
    async changeStatus(request, response) {
      const data = await service.changeStatus({
        id: request.validated.params.id,
        nextStatus: request.validated.body.status,
        reason: request.validated.body.reason,
        amountSpent: request.validated.body.amount_spent,
        actor: actor(request),
      });
      response.json({ success: true, data });
    },
    async reject(request, response) {
      const data = await service.reject({
        id: request.validated.params.id,
        reason: request.validated.body.reason,
        actor: actor(request),
      });
      response.json({ success: true, data });
    },
    async cancel(request, response) {
      const data = await service.cancel({
        id: request.validated.params.id,
        reason: request.validated.body.reason,
        actor: actor(request),
      });
      response.json({ success: true, data });
    },
    async reopen(request, response) {
      const data = await service.reopen({
        id: request.validated.params.id,
        reason: request.validated.body.reason,
        actor: actor(request),
      });
      response.json({ success: true, data });
    },
    async reassign(request, response) {
      const data = await service.reassign({
        id: request.validated.params.id,
        centerId: request.validated.body.centerId,
        reason: request.validated.body.reason,
        actor: actor(request),
      });
      response.json({ success: true, data });
    },
    async assignOrganization(request, response) {
      const data = await service.assignOrganization({
        id: request.validated.params.id,
        organizationId: request.validated.body.organizationId,
        reason: request.validated.body.reason,
        actor: actor(request),
      });
      response.json({ success: true, data });
    },
    async overridePriority(request, response) {
      const data = await service.overridePriority({
        id: request.validated.params.id,
        score: request.validated.body.score,
        reason: request.validated.body.reason,
        actor: actor(request),
      });
      response.status(201).json({ success: true, data });
    },
    async delete(request, response) {
      const data = await service.deleteRequest({
        id: request.validated.params.id,
        actor: actor(request),
      });
      response.json({ success: true, data });
    },
  };
}
