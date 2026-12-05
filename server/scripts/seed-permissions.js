// Seeds the permission catalogue and the Super Admin system flag.
//
// Split out from seed.js because seed.js also overwrites every site setting and
// reloads sample content — which nobody wants to run against a live database
// just to add permissions. This is additive and idempotent.
//
//   node scripts/seed-permissions.js
const path = require("path");

process.chdir(path.join(__dirname, ".."));
require("../src/loadEnv");

const prisma = require("../src/lib/prisma");
const { PERMISSIONS, DEFAULT_ROLE_GRANTS } = require("../src/lib/permissions");

async function main() {
  for (const item of PERMISSIONS) {
    await prisma.permission.upsert({
      where: { name: item.key },
      update: { description: item.label },
      create: { name: item.key, description: item.label },
    });
  }
  console.log(`permissions seeded: ${PERMISSIONS.length}`);

  // The super admin bypasses checks by name, but marking it system stops it
  // being renamed or deleted from the admin UI.
  await prisma.role.updateMany({
    where: { name: "Super Admin" },
    data: { isSystem: true },
  });
  console.log("Super Admin marked as system");

  // Give shipped roles the access they had before permissions existed, so an
  // upgrade does not lock existing staff out. Roles already edited are skipped.
  for (const [roleName, keys] of Object.entries(DEFAULT_ROLE_GRANTS)) {
    const role = await prisma.role.findUnique({ where: { name: roleName } });
    if (!role) continue;
    const existing = await prisma.rolePermission.count({ where: { roleId: role.id } });
    if (existing > 0) {
      console.log(`${roleName}: already has grants, left alone`);
      continue;
    }
    const rows = await prisma.permission.findMany({
      where: { name: { in: keys } },
      select: { id: true, name: true },
    });
    const byName = new Map(rows.map((row) => [row.name, row.id]));
    for (const key of keys) {
      if (!byName.has(key)) continue;
      await prisma.rolePermission.create({
        data: { roleId: role.id, permissionId: byName.get(key) },
      });
    }
    console.log(`${roleName}: granted ${keys.length} sections`);
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
