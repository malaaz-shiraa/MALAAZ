export function createTrackingController(service) {
  return {
    async lookup(request, response) {
      const data = await service.lookup(request.validated.body.trackingCode);
      response.json({ success: true, data });
    },
  };
}
