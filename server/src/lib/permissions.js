// The catalogue of admin sections that can be granted to a role.
//
// The key is what gets stored (Permission.name) and what a route checks with
// requirePermission(key); the label is what the Permissions page shows. Adding a
// section here makes it grantable everywhere at once — the admin UI reads this
// list, and the seed creates the matching Permission rows.
//
// Keep the keys stable: renaming one orphans every role's grant for it.
const PERMISSIONS = [
  { key: "news", label: "News", group: "Content" },
  { key: "events", label: "Events", group: "Content" },
  { key: "announcements", label: "Announcements", group: "Content" },
  { key: "pages", label: "Pages", group: "Content" },
  { key: "navigation", label: "Navigation", group: "Content" },
  { key: "gallery", label: "Gallery", group: "Content" },
  { key: "documents", label: "Documents & Reports", group: "Content" },
  { key: "messages", label: "Enquiries", group: "Content" },
  { key: "principal-officers", label: "Principal Officers", group: "Institution" },
  { key: "faculties", label: "Faculties", group: "Institution" },
  { key: "departments", label: "Departments", group: "Institution" },
  { key: "postgraduate-programmes", label: "Postgraduate Programmes", group: "Institution" },
  { key: "staff", label: "Staff Directory", group: "Institution" },
  { key: "lectures", label: "Inaugural Lectures", group: "Institution" },
  { key: "webinars", label: "Webinars", group: "Institution" },
  { key: "publications", label: "Research & Publications", group: "Research" },
  { key: "repository", label: "Institutional Repository", group: "Research" },
  { key: "library-books", label: "Library Catalogue", group: "Library" },
  { key: "library-e-resources", label: "Library E-Resources", group: "Library" },
  { key: "library-branches", label: "Library Branches", group: "Library" },
  { key: "library-services", label: "Library Services", group: "Library" },
  { key: "settings", label: "Site Settings", group: "Administration" },
  { key: "users", label: "Users & Roles", group: "Administration" },
];

const PERMISSION_KEYS = PERMISSIONS.map((item) => item.key);

// Every non-system role starts here: the four roles the app shipped with, and
// what each could do before permissions existed. Seeding these as real grants
// means an upgrade does not silently take access away from existing staff.
const DEFAULT_ROLE_GRANTS = {
  "Content Editor": [
    "news",
    "events",
    "announcements",
    "pages",
    "navigation",
    "gallery",
    "documents",
    "messages",
    "principal-officers",
    "lectures",
    "webinars",
  ],
  "Academic Editor": [
    "faculties",
    "departments",
    "postgraduate-programmes",
    "staff",
    "lectures",
    "publications",
    "repository",
  ],
  "Admissions Editor": ["pages", "documents", "messages"],
};

// Only these roles may manage other accounts and roles.
const ADMIN_ROLES = ["Super Admin"];

// Roles allowed to sign into the admin at all. A role with no permissions can
// still be created, but its users see nothing; this list is what stops an
// unknown role name from logging in.
const BASE_EDITOR_ROLE = "Super Admin";

module.exports = {
  PERMISSIONS,
  PERMISSION_KEYS,
  DEFAULT_ROLE_GRANTS,
  ADMIN_ROLES,
  BASE_EDITOR_ROLE,
};
