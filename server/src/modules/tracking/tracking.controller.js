export function createTrackingController(service) {
  return {
    async lookup(request, response) {
      try {
        const data = await service.lookup(request.validated.body.trackingCode, {
          client: request.ip || request.socket?.remoteAddress || 'unknown',
        });
        response.json({ success: true, data });
      } catch (error) {
        if (error?.code === 'TRACKING_TEMPORARILY_LIMITED')
          response.setHeader(
            'Retry-After',
            String(error.details?.retryAfterSeconds ?? 600),
          );
        throw error;
      }
    },
  };
}
