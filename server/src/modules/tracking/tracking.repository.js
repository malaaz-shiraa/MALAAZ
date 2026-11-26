export function createTrackingRepository(prismaClient) {
  return {
    findCandidate(candidates) {
      return prismaClient.assistanceRequest.findFirst({
        where: {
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
          updatedAt: true,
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
