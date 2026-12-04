// Provisions the throwaway browser-test database (tests/browser/run.sh):
//   - platform administrator browser.platform;
//   - organization "ملاذ" owning every aid center, with an admin, an operator
//     and a viewer;
//   - organization "شريك الاختبار" owning three water points, with an admin.
// Passwords are random, written only to the accounts file given as the first
// argument (mode 600, tab separated: username, role, password).
//
// Refuses to run against anything but the database run.sh created.
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const TEST_DATABASE = 'malaz_browser_test';

if (process.env.MALAZ_BROWSER_TEST !== '1') {
  console.error('REFUSING: run through tests/browser/run.sh');
  process.exit(1);
}
const accountsFile = process.argv[2];
if (!accountsFile) {
  console.error('Usage: provision.mjs <accounts.tsv>');
  process.exit(1);
}

const { disconnectDatabase, prisma } =
  await import('../../server/src/database/prisma.js');
const { createAdminService } =
  await import('../../server/src/modules/admin/admin.service.js');
const { createCenterOwnershipService } =
  await import('../../server/src/modules/center-ownership/center-ownership.service.js');
const { hashStaffPassword } =
  await import('../../server/src/modules/auth/auth.service.js');

const password = () => randomBytes(18).toString('base64url');

async function main() {
  const [{ name }] = await prisma.$queryRaw`SELECT current_database() AS name`;
  if (name !== TEST_DATABASE)
    throw new Error(`connected to "${name}", not ${TEST_DATABASE}`);
  if ((await prisma.staffUser.count()) > 0)
    throw new Error('staff accounts already exist; expected a fresh database');

  const rows = [];
  const platformPassword = password();
  const platform = await prisma.staffUser.create({
    data: {
      usernameNormalized: 'browser.platform',
      displayName: 'مدير المنصة (اختبار)',
      passwordHash: await hashStaffPassword(platformPassword),
      isPlatformAdmin: true,
    },
  });
  rows.push(['browser.platform', 'platform_admin', platformPassword]);
  const actor = {
    staffUserId: platform.id,
    platformAdmin: true,
    organizationIds: [],
    organizations: [],
  };
  const admin = createAdminService(prisma);
  const ownership = createCenterOwnershipService(prisma);

  async function organization(orgName, centers, accounts) {
    const created = await admin.createOrganization({ name: orgName }, actor);
    for (const center of centers)
      await ownership.change({
        centerId: center.id,
        organizationId: created.id,
        reason: 'إعداد اختبارات المتصفح',
        actor,
      });
    for (const [username, role] of accounts) {
      const secret = password();
      await admin.createStaff(
        {
          username,
          displayName: username,
          password: secret,
          passwordConfirmation: secret,
          memberships: [{ organizationId: created.id, role }],
        },
        actor,
      );
      rows.push([username, role, secret]);
    }
  }

  const aidCenters = await prisma.center.findMany({
    where: { centerType: 'aid_center' },
    select: { id: true },
  });
  if (aidCenters.length === 0) throw new Error('no aid centers imported');
  // The dataset's aid centers are demonstration records, never routed in
  // production. In this throwaway database only, they stand in for verified
  // centers so the routed workflow can be exercised; e2e.mjs flags them
  // again for the pending-triage scenario.
  await prisma.center.updateMany({
    where: { id: { in: aidCenters.map(({ id }) => id) } },
    data: { isDemonstration: false },
  });
  await organization('ملاذ', aidCenters, [
    ['browser.malaz.admin', 'ngo_admin'],
    ['browser.malaz.operator', 'ngo_operator'],
    ['browser.malaz.viewer', 'ngo_viewer'],
  ]);
  const waterPoints = await prisma.center.findMany({
    where: { centerType: 'water_point', organizationId: null },
    select: { id: true },
    orderBy: { id: 'asc' },
    take: 3,
  });
  await organization('شريك الاختبار', waterPoints, [
    ['browser.partner.admin', 'ngo_admin'],
  ]);

  writeFileSync(
    accountsFile,
    `${rows.map((row) => row.join('\t')).join('\n')}\n`,
    { mode: 0o600 },
  );
  console.log(
    `provisioned ${rows.length} accounts, ${aidCenters.length} aid centers for ملاذ, ${waterPoints.length} water points for the partner`,
  );
}

main()
  .catch((error) => {
    console.error(`provisioning failed: ${error.code ?? ''} ${error.message}`);
    process.exitCode = 1;
  })
  .finally(() => disconnectDatabase());
