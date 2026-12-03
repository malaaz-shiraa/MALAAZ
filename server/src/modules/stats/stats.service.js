import { fromPiasters, toPiasters } from '../../lib/money.js';
import {
  DONATION_CHANNELS,
  NEED_TYPES,
} from '../donations/donations.schemas.js';

// Requests the AI could not classify are grouped as "unclassified".
const needKey = (needType) => needType ?? 'unclassified';

function byNeedType(rows, valueOf) {
  const totals = Object.fromEntries(NEED_TYPES.map((type) => [type, 0]));
  for (const row of rows) {
    const key = needKey(row.aiNeedType ?? row.earmarkNeedType);
    totals[key] = (totals[key] ?? 0) + valueOf(row);
  }
  return totals;
}

// Coverage is a ratio of piasters, rounded for display.
const ratio = (part, whole) =>
  whole > 0 ? Math.round((part / whole) * 10_000) / 10_000 : null;

export function createStatsService(
  repository,
  { shortageThreshold = 0.5, now = () => new Date() } = {},
) {
  // Public transparency figures (data schema v1):
  //   incoming = SUM(donations.amount)
  //   expenses = SUM(requests.amount_spent)
  //   balance  = incoming − expenses
  async function publicStats() {
    const snapshot = await repository.snapshot();
    const incoming = toPiasters(snapshot.incoming._sum.amount);
    const expenses = toPiasters(snapshot.expenses._sum.amountSpent);

    const spentByNeed = byNeedType(snapshot.expensesByNeedType, (row) =>
      toPiasters(row._sum.amountSpent),
    );
    const delivered = Object.fromEntries(
      NEED_TYPES.map((type) => [type, { delivered: 0, total: 0 }]),
    );
    for (const row of snapshot.requestsByNeedTypeAndStatus) {
      const key = needKey(row.aiNeedType);
      delivered[key] ??= { delivered: 0, total: 0 };
      delivered[key].total += row._count._all;
      if (row.status === 'delivered')
        delivered[key].delivered += row._count._all;
    }
    const centersById = new Map(
      snapshot.centers.map((center) => [center.id, center]),
    );
    const channels = new Map(
      snapshot.donationsByChannel.map((row) => [row.channel, row]),
    );

    // General (no need type and no center) versus earmarked donations.
    const funding = {
      general: { amount: 0, count: 0 },
      earmarked: { amount: 0, count: 0 },
      earmarkedToNeedType: { amount: 0, count: 0 },
      earmarkedToCenter: { amount: 0, count: 0 },
    };
    for (const row of snapshot.donationsByEarmark ?? []) {
      const buckets = [
        row.toNeedType || row.toCenter ? funding.earmarked : funding.general,
        ...(row.toNeedType ? [funding.earmarkedToNeedType] : []),
        ...(row.toCenter ? [funding.earmarkedToCenter] : []),
      ];
      for (const bucket of buckets) {
        bucket.amount += toPiasters(row.amount);
        bucket.count += Number(row.count);
      }
    }
    const centers = { total: 0, byType: {}, byOperationalStatus: {} };
    for (const row of snapshot.centersByTypeAndStatus ?? []) {
      const count = row._count._all;
      centers.total += count;
      centers.byType[row.centerType] =
        (centers.byType[row.centerType] ?? 0) + count;
      centers.byOperationalStatus[row.operationalStatus] =
        (centers.byOperationalStatus[row.operationalStatus] ?? 0) + count;
    }
    const withExpense = snapshot.expenses._count?._all ?? 0;

    return {
      currency: 'EGP',
      generatedAt: now().toISOString(),
      totals: {
        incoming: fromPiasters(incoming),
        expenses: fromPiasters(expenses),
        balance: fromPiasters(incoming - expenses),
        donationCount: snapshot.incoming._count._all,
        deliveredRequests: Object.values(delivered).reduce(
          (sum, entry) => sum + entry.delivered,
          0,
        ),
        // Total expenses ÷ requests with a recorded expense, in piasters.
        averageExpensePerDelivered: withExpense
          ? fromPiasters(Math.round(expenses / withExpense))
          : null,
      },
      funding: Object.fromEntries(
        Object.entries(funding).map(([key, bucket]) => [
          key,
          { amount: fromPiasters(bucket.amount), count: bucket.count },
        ]),
      ),
      centers,
      expensesByNeedType: Object.entries(spentByNeed).map(
        ([needType, amount]) => ({ needType, amount: fromPiasters(amount) }),
      ),
      expensesByCenter: snapshot.expensesByCenter
        .map((row) => {
          const center = centersById.get(row.centerId);
          return {
            centerId: row.centerId,
            centerName: center?.name ?? null,
            city: center?.city ?? null,
            governorate: center?.governorate ?? null,
            amount: fromPiasters(toPiasters(row._sum.amountSpent)),
          };
        })
        .sort((a, b) => b.amount - a.amount),
      deliveredRequestsByNeedType: Object.entries(delivered).map(
        ([needType, counts]) => ({ needType, ...counts }),
      ),
      donationsByDate: snapshot.donationsByDay.map((row) => ({
        date: row.day,
        amount: fromPiasters(toPiasters(row.amount)),
        count: Number(row.count),
      })),
      donationsByChannel: DONATION_CHANNELS.map((channel) => ({
        channel,
        amount: fromPiasters(toPiasters(channels.get(channel)?._sum.amount)),
        count: channels.get(channel)?._count._all ?? 0,
      })),
    };
  }

  // Funding shortages (plan-add.pdf, "تنبيه البند الناقص"): a need type is
  // underfunded when the donations EARMARKED for it are below
  // `shortageThreshold` × what was spent on it. This compares earmarked
  // funds per need type only; general (unearmarked) donations and the
  // overall balance are reported separately and are not part of the rule.
  async function shortages() {
    const snapshot = await repository.snapshot();
    const spent = byNeedType(snapshot.expensesByNeedType, (row) =>
      toPiasters(row._sum.amountSpent),
    );
    let unearmarked = 0;
    const earmarked = Object.fromEntries(NEED_TYPES.map((type) => [type, 0]));
    for (const row of snapshot.earmarkedByNeedType) {
      if (row.earmarkNeedType === null)
        unearmarked += toPiasters(row._sum.amount);
      else earmarked[row.earmarkNeedType] += toPiasters(row._sum.amount);
    }
    const needTypes = NEED_TYPES.map((needType) => {
      const expenses = spent[needType];
      const funded = earmarked[needType];
      const required = Math.ceil(expenses * shortageThreshold);
      const underfunded = expenses > 0 && funded < expenses * shortageThreshold;
      return {
        needType,
        earmarkedIncoming: fromPiasters(funded),
        expenses: fromPiasters(expenses),
        coverageRatio: ratio(funded, expenses),
        underfunded,
        // Earmarked donations still needed to reach the threshold.
        shortfall: underfunded ? fromPiasters(required - funded) : 0,
      };
    });
    return {
      currency: 'EGP',
      generatedAt: now().toISOString(),
      basis: 'earmarked_donations_vs_expenses_by_need_type',
      threshold: shortageThreshold,
      rule: `underfunded when earmarked donations < ${shortageThreshold} × expenses`,
      underfunded: needTypes
        .filter((entry) => entry.underfunded)
        .map((entry) => entry.needType),
      needTypes,
      // Not earmarked for any need type: available to all of them, and not
      // counted by the rule above.
      unearmarkedIncoming: fromPiasters(unearmarked),
    };
  }

  return { publicStats, shortages };
}
