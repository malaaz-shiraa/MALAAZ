// Provisions the competition demo on the isolated preview database only:
//   - the organization "ملاذ" explicitly owning the 12 aid centers of the
//     plan's scenario (every center of type aid_center in the seed data);
//   - one account each for ngo_admin, ngo_operator and ngo_viewer.
// Everything goes through the same services as the admin API, so every
// change is recorded in the audit and ownership history with the chosen
// platform administrator as the actor. Interactive: passwords are typed at
// hidden prompts and never stored, printed or hardcoded. Idempotent.
//
// Run through scripts/preview/demo-setup.sh (it loads the preview
// environment and runs the database guard first).
import { stdin } from 'node:process';

import { disconnectDatabase, prisma } from '../src/database/prisma.js';
import { createAdminService } from '../src/modules/admin/admin.service.js';
import { createCenterOwnershipService } from '../src/modules/center-ownership/center-ownership.service.js';
import { ask, readNewPassword } from './lib/prompt.js';

const ORGANIZATION_NAME = 'ملاذ';
const EXPECTED_AID_CENTERS = 12;
const ACCOUNTS = [
  {
    role: 'ngo_admin',
    username: 'malaz.admin',
    displayName: 'مدير منظمة ملاذ',
  },
  {
    role: 'ngo_operator',
    username: 'malaz.operator',
    displayName: 'مشغّل منظمة ملاذ',
  },
  {
    role: 'ngo_viewer',
    username: 'malaz.viewer',
    displayName: 'مُطّلع منظمة ملاذ',
  },
];

function refuse(message) {
  console.error(`REFUSING: ${message}`);
  process.exit(1);
}

async function main() {
  if (!stdin.isTTY) refuse('run this in an interactive terminal');
  if (process.env.MALAZ_PREVIEW_MODE !== '1')
    refuse('preview mode is not enabled');
  const [{ name }] = await prisma.$queryRaw`SELECT current_database() AS name`;
  if (name !== 'malaz_qa')
    refuse(`connected to "${name}", not the preview malaz_qa`);

  const adminUsername = (
    await ask('Platform administrator username (acts as the audited actor)')
  ).toLowerCase();
  const admin = await prisma.staffUser.findFirst({
    where: {
      usernameNormalized: adminUsername,
      isActive: true,
      isPlatformAdmin: true,
    },
    select: { id: true },
  });
  if (!admin)
    refuse(
      'no active platform administrator with that username (create one with scripts/preview/admin.sh)',
    );
  const actor = {
    staffUserId: admin.id,
    platformAdmin: true,
    organizationIds: [],
    organizations: [],
  };
  const adminService = createAdminService(prisma);
  const ownership = createCenterOwnershipService(prisma);

  // 1. Organization
  let organization = await prisma.organization.findFirst({
    where: { name: ORGANIZATION_NAME },
    select: { id: true, isActive: true },
  });
  if (!organization) {
    const created = await adminService.createOrganization(
      { name: ORGANIZATION_NAME },
      actor,
    );
    organization = { id: created.id, isActive: true };
    console.log(`Created organization "${ORGANIZATION_NAME}".`);
  } else console.log(`Organization "${ORGANIZATION_NAME}" already exists.`);
  if (!organization.isActive)
    refuse(`organization "${ORGANIZATION_NAME}" is deactivated`);

  // 2. Explicit ownership of the plan's 12 aid centers
  const aidCenters = await prisma.center.findMany({
    where: { centerType: 'aid_center' },
    select: { id: true, organizationId: true },
  });
  if (aidCenters.length !== EXPECTED_AID_CENTERS)
    refuse(
      `expected ${EXPECTED_AID_CENTERS} aid centers in the seed data, found ${aidCenters.length}`,
    );
  let assigned = 0;
  for (const center of aidCenters) {
    if (center.organizationId === organization.id) continue;
    if (center.organizationId)
      refuse(
        `aid center ${center.id} is owned by another organization; resolve it in the admin UI first`,
      );
    await ownership.change({
      centerId: center.id,
      organizationId: organization.id,
      reason: 'مراكز منظمة ملاذ في سيناريو العرض',
      actor,
    });
    assigned += 1;
  }
  const owned = await prisma.center.groupBy({
    by: ['centerType'],
    where: { organizationId: organization.id },
    _count: true,
  });
  const ownedAid =
    owned.find((row) => row.centerType === 'aid_center')?._count ?? 0;
  const ownedOther = owned.filter(
    (row) => row.centerType !== 'aid_center',
  ).length;
  if (ownedAid !== EXPECTED_AID_CENTERS || ownedOther !== 0)
    refuse(
      `ownership check failed: ${ownedAid} aid centers and ${ownedOther} other types owned`,
    );
  console.log(
    `Ownership: "${ORGANIZATION_NAME}" owns exactly ${ownedAid} aid centers (${assigned} newly assigned).`,
  );

  // 3. NGO accounts (interactive)
  for (const account of ACCOUNTS) {
    const username = (
      await ask(`Username for ${account.role}`, account.username)
    ).toLowerCase();
    const exists = await prisma.staffUser.findUnique({
      where: { usernameNormalized: username },
      select: { id: true },
    });
    if (exists) {
      console.log(
        `  ${username} already exists; left unchanged (manage it in the admin UI).`,
      );
      continue;
    }
    const displayName = await ask(
      `Display name for ${username}`,
      account.displayName,
    );
    const password = await readNewPassword(`Password for ${username}`);
    await adminService.createStaff(
      {
        username,
        displayName,
        password,
        passwordConfirmation: password,
        memberships: [{ organizationId: organization.id, role: account.role }],
      },
      actor,
    );
    console.log(`  Created ${username} (${account.role}).`);
  }
  console.log('Demo provisioning complete. No password was stored or printed.');
}

main()
  .catch((error) => {
    console.error(
      `Demo provisioning failed: ${error.code ?? ''} ${error.message}`,
    );
    process.exitCode = 1;
  })
  .finally(() => disconnectDatabase());
