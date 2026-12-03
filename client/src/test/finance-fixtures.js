// Shared fixtures for the finance screens.
// The figures of the approved baseline (server/test/stats.test.js).
export const publicStats = {
  currency: 'EGP',
  generatedAt: '2026-12-03T12:00:00.000Z',
  totals: {
    incoming: 154800,
    expenses: 118770,
    balance: 36030,
    donationCount: 300,
    deliveredRequests: 62,
    averageExpensePerDelivered: 1915.65,
  },
  funding: {
    general: { amount: 55800, count: 121 },
    earmarked: { amount: 99000, count: 179 },
    earmarkedToNeedType: { amount: 99000, count: 179 },
    earmarkedToCenter: { amount: 13750, count: 55 },
  },
  centers: {
    total: 495,
    byType: { aid_center: 12, hospital: 226, clinic: 131, water_point: 126 },
    byOperationalStatus: { active: 493, temporarily_closed: 2 },
  },
  expensesByNeedType: [
    { needType: 'food', amount: 30560 },
    { needType: 'medical', amount: 27540 },
  ],
  expensesByCenter: [
    {
      centerId: 'c1',
      centerName: 'مركز شباب الدقي',
      city: 'الدقي',
      governorate: 'الجيزة',
      amount: 9000,
    },
  ],
  deliveredRequestsByNeedType: [],
  donationsByDate: [{ date: '2026-11-14', amount: 1200, count: 3 }],
  donationsByChannel: [{ channel: 'vodafone_cash', amount: 50000, count: 90 }],
};
export const shortages = {
  currency: 'EGP',
  threshold: 0.5,
  underfunded: ['medical'],
  needTypes: [
    {
      needType: 'medical',
      earmarkedIncoming: 1750,
      expenses: 27540,
      coverageRatio: 0.0635,
      underfunded: true,
      shortfall: 12020,
    },
    {
      needType: 'shelter',
      earmarkedIncoming: 33750,
      expenses: 45610,
      coverageRatio: 0.74,
      underfunded: false,
      shortfall: 0,
    },
  ],
  unearmarkedIncoming: 55800,
};
