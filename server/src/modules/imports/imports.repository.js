function sumCounts(counts) {
  return Object.values(counts).reduce((total, count) => total + count, 0);
}

async function getApplicationCounts(client) {
  const [
    centers,
    requests,
    staffUsers,
    requestStatusHistory,
    centerStatusHistory,
    assignmentHistory,
    priorityOverrides,
    aiAssessments,
    donations,
  ] = await Promise.all([
    client.center.count(),
    client.assistanceRequest.count(),
    client.staffUser.count(),
    client.requestStatusHistory.count(),
    client.centerStatusHistory.count(),
    client.requestAssignmentHistory.count(),
    client.requestPriorityOverride.count(),
    client.aiAssessment.count(),
    client.donation.count(),
  ]);

  return {
    centers,
    requests,
    staffUsers,
    requestStatusHistory,
    centerStatusHistory,
    assignmentHistory,
    priorityOverrides,
    aiAssessments,
    donations,
  };
}

// Financial import (finance-import.js): reads and writes for one run.
function financeMethods(transaction) {
  return {
    async loadFinanceState({
      centerSourceIds,
      requestSourceIds,
      donationSourceIds,
    }) {
      const [centers, requests, donations] = await Promise.all([
        transaction.center.findMany({
          where: { sourceId: { in: [...new Set(centerSourceIds)] } },
          select: { id: true, sourceId: true, centerType: true },
        }),
        transaction.assistanceRequest.findMany({
          where: { sourceId: { in: requestSourceIds } },
          select: {
            id: true,
            sourceId: true,
            status: true,
            amountSpent: true,
            updatedAt: true,
          },
        }),
        transaction.donation.findMany({
          where: { sourceId: { in: donationSourceIds } },
          select: {
            sourceId: true,
            amount: true,
            channel: true,
            donorType: true,
            donorName: true,
            country: true,
            earmarkNeedType: true,
            earmarkCenterId: true,
            inKindDescription: true,
            createdAt: true,
          },
        }),
      ]);
      return {
        centers: new Map(centers.map((row) => [row.sourceId, row])),
        requests: new Map(requests.map((row) => [row.sourceId, row])),
        donations: new Map(donations.map((row) => [row.sourceId, row])),
      };
    },

    async insertDonations(rows) {
      if (rows.length === 0) return 0;
      const result = await transaction.donation.createMany({ data: rows });
      return result.count;
    },

    // Only an empty expense of a request that is still delivered; the
    // request's updated_at is kept.
    async fillExpense({ id, amountSpent, updatedAt }) {
      const result = await transaction.assistanceRequest.updateMany({
        where: { id, status: 'delivered', amountSpent: null },
        data: { amountSpent, updatedAt },
      });
      return result.count;
    },

    // One run row per (dataset, source hash); a repeated run adds none.
    recordRuns(runs) {
      const now = new Date();
      return transaction.datasetImportRun.createMany({
        data: runs.map((run) => ({
          ...run,
          status: 'completed',
          startedAt: now,
          completedAt: now,
        })),
        skipDuplicates: true,
      });
    },
  };
}

export function createImportsRepository(prismaClient) {
  return {
    // Serializable, all or nothing. A dry run is a READ ONLY transaction:
    // PostgreSQL itself refuses any write.
    async withFinanceTransaction(operation, { readOnly = false } = {}) {
      try {
        return await prismaClient.$transaction(
          async (transaction) => {
            if (readOnly)
              await transaction.$executeRawUnsafe('SET TRANSACTION READ ONLY');
            return operation(financeMethods(transaction));
          },
          { isolationLevel: 'Serializable', timeout: 60_000 },
        );
      } catch (error) {
        if (error?.name === 'FinanceImportError') throw error;
        // Driver errors can carry connection details or values: not echoed.
        throw new Error('Finance import failed and was rolled back', {
          cause: error,
        });
      }
    },

    async inspectState(datasetNames) {
      try {
        const [counts, importRuns] = await Promise.all([
          getApplicationCounts(prismaClient),
          prismaClient.datasetImportRun.findMany({
            where: { datasetName: { in: datasetNames } },
            select: {
              datasetName: true,
              sha256: true,
              status: true,
              recordCount: true,
              insertedCount: true,
            },
          }),
        ]);

        return {
          counts,
          applicationRecordCount: sumCounts(counts),
          importRuns,
        };
      } catch {
        throw new Error('Database import state inspection failed');
      }
    },

    async applyInitial(plan, { verifyBeforeCommit } = {}) {
      try {
        return await prismaClient.$transaction(async (transaction) => {
          await transaction.datasetImportRun.createMany({
            data: plan.importRuns.map((run) => ({
              ...run,
              status: 'started',
              insertedCount: 0,
              updatedCount: 0,
            })),
          });

          await transaction.center.createMany({ data: plan.centers });
          const centerRows = await transaction.center.findMany({
            where: {
              sourceId: { in: plan.centers.map(({ sourceId }) => sourceId) },
            },
            select: { id: true, sourceId: true },
          });
          const centerIds = new Map(
            centerRows.map(({ id, sourceId }) => [sourceId, id]),
          );

          if (centerIds.size !== plan.centers.length) {
            throw new Error('Imported center identity verification failed');
          }

          await transaction.centerStatusHistory.createMany({
            data: plan.centerHistory.map(({ centerSourceId, ...history }) => ({
              ...history,
              centerId: centerIds.get(centerSourceId),
            })),
          });

          await transaction.assistanceRequest.createMany({
            data: plan.requests.map(({ centerSourceId, ...request }) => ({
              ...request,
              centerId: centerIds.get(centerSourceId),
            })),
          });
          const requestRows = await transaction.assistanceRequest.findMany({
            where: {
              sourceId: { in: plan.requests.map(({ sourceId }) => sourceId) },
            },
            select: { id: true, sourceId: true },
          });
          const requestIds = new Map(
            requestRows.map(({ id, sourceId }) => [sourceId, id]),
          );

          if (requestIds.size !== plan.requests.length) {
            throw new Error('Imported request identity verification failed');
          }

          await transaction.requestStatusHistory.createMany({
            data: plan.requestHistory.map(
              ({ requestSourceId, ...history }) => ({
                ...history,
                requestId: requestIds.get(requestSourceId),
              }),
            ),
          });
          await transaction.aiAssessment.createMany({
            data: plan.aiAssessments.map(
              ({ requestSourceId, ...assessment }) => ({
                ...assessment,
                requestId: requestIds.get(requestSourceId),
              }),
            ),
          });

          const counts = await getApplicationCounts(transaction);
          const expectedCounts = {
            centers: plan.centers.length,
            requests: plan.requests.length,
            staffUsers: 0,
            requestStatusHistory: plan.requestHistory.length,
            centerStatusHistory: plan.centerHistory.length,
            assignmentHistory: 0,
            priorityOverrides: 0,
            aiAssessments: plan.aiAssessments.length,
            donations: 0,
          };

          if (JSON.stringify(counts) !== JSON.stringify(expectedCounts)) {
            throw new Error('Post-import database count verification failed');
          }

          for (const run of plan.importRuns) {
            await transaction.datasetImportRun.update({
              where: {
                datasetName_sha256: {
                  datasetName: run.datasetName,
                  sha256: run.sha256,
                },
              },
              data: {
                status: 'completed',
                insertedCount: run.insertedCount,
                completedAt: new Date(),
              },
            });
          }

          if (verifyBeforeCommit) await verifyBeforeCommit();

          return counts;
        });
      } catch {
        throw new Error('Atomic database import failed and was rolled back');
      }
    },
  };
}
