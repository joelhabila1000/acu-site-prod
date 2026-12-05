const prisma = require("../lib/prisma");
const { PERMISSION_KEYS, PERMISSIONS, ADMIN_ROLES } = require("../lib/permissions");

// Only permissions this server actually understands are stored, so a typo or a
// stale client cannot grant a section that does not exist.
function cleanPermissions(input) {
  if (!Array.isArray(input)) return [];
  const allowed = new Set(PERMISSION_KEYS);
  return [...new Set(input.filter((key) => allowed.has(key)))];
}

// Rows for the join table. Prisma rejects mixing a scalar foreign key
// (`roleId`) with a nested relation in the same create, so both sides are
// connected through their relations here.
function grantRows(keys) {
  return keys.map((key) => ({ permission: { connect: { name: key } } }));
}

// Permission ids by name, so the update path can write plain scalars.
async function permissionIds(keys) {
  const rows = await prisma.permission.findMany({
    where: { name: { in: keys } },
    select: { id: true, name: true },
  });
  return new Map(rows.map((row) => [row.name, row.id]));
}

async function list(req, res) {
  const roles = await prisma.role.findMany({
    orderBy: [{ isSystem: "desc" }, { id: "asc" }],
    include: {
      _count: { select: { users: true } },
      rolePermissions: { select: { permission: { select: { name: true } } } },
    },
  });
  res.json({
    data: roles.map((role) => ({
      id: role.id,
      name: role.name,
      description: role.description || "",
      isSystem: role.isSystem,
      userCount: role._count.users,
      permissions: role.rolePermissions
        .map((row) => row.permission.name)
        .filter(Boolean)
        .sort(),
    })),
    total: roles.length,
    // The catalogue, so the UI labels checkboxes without hard-coding them.
    catalogue: PERMISSIONS,
  });
}

async function create(req, res) {
  const name = String(req.body?.name || "").trim();
  const description = String(req.body?.description || "").trim();
  if (!name) return res.status(400).json({ error: "Role name is required" });
  if (ADMIN_ROLES.includes(name)) {
    return res.status(400).json({ error: "That role name is reserved" });
  }

  const existing = await prisma.role.findUnique({ where: { name } });
  if (existing) {
    return res.status(409).json({ error: "A role with that name already exists" });
  }

  const permissions = cleanPermissions(req.body?.permissions);
  const created = await prisma.role.create({
    data: {
      name,
      description: description || null,
      // Connect through the relation, not a scalar roleId, matching grantRows.
      rolePermissions: { create: grantRows(permissions) },
    },
  });
  res.status(201).json({ id: created.id, name: created.name });
}

async function update(req, res) {
  const id = Number(req.params.id);
  const role = await prisma.role.findUnique({ where: { id } });
  if (!role) return res.status(404).json({ error: "Not found" });
  if (role.isSystem) {
    return res
      .status(400)
      .json({ error: "The super admin role cannot be changed" });
  }

  const data = {};
  if (req.body?.description !== undefined) {
    data.description = String(req.body.description).trim() || null;
  }

  // Renaming is allowed, but not onto another role's name.
  if (req.body?.name !== undefined) {
    const name = String(req.body.name).trim();
    if (!name) return res.status(400).json({ error: "Role name is required" });
    if (ADMIN_ROLES.includes(name)) {
      return res.status(400).json({ error: "That role name is reserved" });
    }
    const clash = await prisma.role.findFirst({ where: { name, NOT: { id } } });
    if (clash) {
      return res.status(409).json({ error: "A role with that name already exists" });
    }
    data.name = name;
  }

  await prisma.$transaction(async (tx) => {
    if (Object.keys(data).length) {
      await tx.role.update({ where: { id }, data });
    }
    if (req.body?.permissions !== undefined) {
      const permissions = cleanPermissions(req.body.permissions);
      // Replace wholesale: the client sends the full set it wants the role to
      // have, so a removal is expressed by omission.
      await tx.rolePermission.deleteMany({ where: { roleId: id } });
      if (permissions.length) {
        // Scalar ids on both sides here: inside createMany there is no relation
        // syntax, and mixing the two forms is what Prisma rejects.
        const ids = await permissionIds(permissions);
        await tx.rolePermission.createMany({
          data: permissions
            .filter((key) => ids.has(key))
            .map((key) => ({ roleId: id, permissionId: ids.get(key) })),
          skipDuplicates: true,
        });
      }
    }
  });

  res.json({ success: true });
}

async function remove(req, res) {
  const id = Number(req.params.id);
  const role = await prisma.role.findUnique({
    where: { id },
    include: { _count: { select: { users: true } } },
  });
  if (!role) return res.status(404).json({ error: "Not found" });
  if (role.isSystem) {
    return res
      .status(400)
      .json({ error: "The super admin role cannot be deleted" });
  }
  if (role._count.users > 0) {
    return res.status(400).json({
      error: `${role._count.users} user(s) still have this role — move them first`,
    });
  }
  // The grants are part of the role, so remove them in the same transaction.
  // The foreign key is RESTRICT, so deleting the role alone fails with P2003.
  // (The schema declares onDelete: Cascade; this also covers a database whose
  // constraint predates that and is still RESTRICT.)
  await prisma.$transaction([
    prisma.rolePermission.deleteMany({ where: { roleId: id } }),
    prisma.role.delete({ where: { id } }),
  ]);
  res.json({ success: true });
}

function handle(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

module.exports = {
  list: handle(list),
  create: handle(create),
  update: handle(update),
  remove: handle(remove),
};
