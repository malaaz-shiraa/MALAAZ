export function createTrackingRepository(prismaClient) {
  return {
    findCandidate(candidates) {
      return prismaClient.assistanceRequest.findFirst({
        where: {
          deletedAt: null,
          OR: candidates.map((candidate) => ({
            trackingCodeDigest: candidate.digest,
            trackingHmacKeyVersion: candidate.keyVersion,
            trackingCodeVersion: candidate.formatVersion,
          })),
        },
        select: {
          trackingCodeDigest: true,
          trackingHmacKeyVersion: true,
          status: true,
          createdAt: true,
          updatedAt: true,
          // Citizen-safe history: status and time only. Staff reasons and
          // actors are internal and never returned to the public.
          statusHistory: {
            select: {
              fromStatus: true,
              toStatus: true,
              createdAt: true,
              actorType: true,
            },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            take: 50,
          },
          center: {
            select: {
              id: true,
              name: true,
              city: true,
              governorate: true,
              operationalStatus: true,
            },
          },
        },
      });
    },
  };
}
