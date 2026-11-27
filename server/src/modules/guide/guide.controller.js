export function createGuideController(service) {
  return {
    async list(request, response) {
      const data = await service.list(request.validated.query);
      response.json({ success: true, data, meta: { total: data.length } });
    },
    async get(request, response) {
      const data = await service.get(request.validated.params.id);
      response.json({ success: true, data });
    },
  };
}
