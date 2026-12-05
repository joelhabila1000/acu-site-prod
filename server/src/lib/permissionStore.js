// Loads the permission keys a role has been granted.
//
// Returned as a Set so route checks are O(1) and callers can cheaply ask
// "can this role use section X?". Super Admin is short-circuited: it must
// always pass, so a half-finished migration can never lock the owner out.
const prisma = require("./prisma");
const { SUPER_ADMIN } = require("./roles");

async function loadPermissions(roleId, roleName) {
  if (roleName === SUPER_ADMIN) {
    const all = await prisma.permission.findMany({ select: { name: true } });
    return new Set(all.map((row) => row.name));
  }
  if (!roleId) return new Set();

  const rows = await prisma.rolePermission.findMany({
    where: { roleId },
    select: { permission: { select: { name: true } } },
  });
  return new Set(rows.map((row) => row.permission.name).filter(Boolean));
}

module.exports = { loadPermissions };
