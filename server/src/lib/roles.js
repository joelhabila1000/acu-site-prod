// Role authorisation helpers.
//
// Historically the API authorised by role *name*: a hard-coded list of four
// roles was allowed into the admin, and anything else was refused. Custom roles
// need something finer, so section access is now decided by the RolePermission
// table (see lib/permissions.js) rather than by name.
//
// Super Admin stays a name-based bypass: it must always have full access, even
// if its grants were somehow emptied, or the installation could lock itself out.

const SUPER_ADMIN = "Super Admin";

// The roles the app shipped with, and what each could do before permissions
// existed. Still used for descriptions and for the "is this an editor at all?"
// checks on shared public GET routes.
const ROLE_DESCRIPTIONS = {
  "Super Admin": "Full access",
  "Content Editor": "Manage pages, news, events",
  "Academic Editor": "Manage faculties, departments, programmes, staff",
  "Admissions Editor": "Manage admissions content",
};

const EDITOR_ROLES = [
  SUPER_ADMIN,
  "Content Editor",
  "Academic Editor",
  "Admissions Editor",
];

const ADMIN_ROLES = [SUPER_ADMIN];

module.exports = {
  SUPER_ADMIN,
  EDITOR_ROLES,
  ADMIN_ROLES,
  ROLE_DESCRIPTIONS,
};
