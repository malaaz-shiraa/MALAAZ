export function createCentersController(service) {
  return {
    async list(request, response) {
      const result = await service.list(request.validated.query);
      response.json({ success: true, ...result });
    },

    async get(request, response) {
      const data = await service.get(request.validated.params.id);
      response.json({ success: true, data });
    },
  };
}
