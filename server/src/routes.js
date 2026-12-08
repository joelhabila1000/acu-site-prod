const express = require("express");
const rateLimit = require("express-rate-limit");
const router = express.Router();
const auth = require("./controllers/auth");
// Section-level guard: requirePermission("news") lets through only a role that
// has been granted that section (Super Admin always passes).
const { requirePermission } = auth;
const transcript = require("./controllers/transcriptApplications");
const news = require("./controllers/news");
const events = require("./controllers/events");
const principalOfficers = require("./controllers/principalOfficers");
const faculties = require("./controllers/faculties");
const gallery = require("./controllers/gallery");
const settings = require("./controllers/settings");
const pages = require("./controllers/pages");
const uploads = require("./controllers/uploads");
const documents = require("./controllers/documents");
const staff = require("./controllers/staff");
const departments = require("./controllers/departments");
const users = require("./controllers/users");
const roles = require("./controllers/roles");
const announcements = require("./controllers/announcements");
const lectures = require("./controllers/lectures");
const webinars = require("./controllers/webinars");
const messages = require("./controllers/messages");
const programmes = require("./controllers/programmes");
const publications = require("./controllers/publications");
const repository = require("./controllers/repository");
const libraryBooks = require("./controllers/libraryBooks");
const libraryEResources = require("./controllers/libraryEResources");
const libraryBranches = require("./controllers/libraryBranches");
const libraryServices = require("./controllers/libraryServices");
const studentAuth = require("./controllers/studentAuth");
const hostel = require("./controllers/hostel");
const hostelApplications = require("./controllers/hostelApplications");
const hostelPayments = require("./controllers/hostelPayments");
const maintenance = require("./controllers/maintenance");

// Auth
router.post("/auth/login", auth.loginLimiter, auth.login);
// The signed-in admin's own identity and grants, so the UI can show only the
// sections that role may use.
router.get("/auth/me", auth.requireAuth, (req, res) => {
  res.json({
    id: req.user.userId,
    name: req.user.name,
    email: req.user.email,
    role: { id: req.user.roleId, name: req.user.roleName },
    permissions: [...(req.user.permissions || [])].sort(),
  });
});

// Transcript & academic-document requests. Submission, tracking and the two
// supporting uploads are public, so they are rate limited; everything else is
// editor-only.
const transcriptLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
});

// Uploads are much more expensive than a form post, so they get their own tight
// budget: 10 files per 15 minutes per IP caps a disk-filling run at ~200 MB
// instead of the ~1.2 GB the general limiter allowed.
const transcriptUploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many uploads. Please try again later." },
});

router.get("/transcript-applications/track", transcriptLimiter, transcript.track);
router.post("/transcript-applications", transcriptLimiter, transcript.create);
router.post(
  "/transcript-applications/uploads",
  transcriptUploadLimiter,
  uploads.parseTranscriptUpload,
  uploads.putTranscriptDocument,
);
// A stored document is reachable only with its signed token (or as an editor),
// never by guessing a path.
router.get(
  "/transcript-applications/document/:token",
  transcriptLimiter,
  uploads.getDocument,
);
router.get(
  "/transcript-applications/document-by-name/:name",
  requirePermission("documents"),
  uploads.getDocumentForEditor,
);
router.get("/transcript-applications", requirePermission("documents"), transcript.list);
router.get("/transcript-applications/:id", requirePermission("documents"), transcript.get);
router.put("/transcript-applications/:id", requirePermission("documents"), transcript.update);
router.delete(
  "/transcript-applications/:id",
  requirePermission("documents"),
  transcript.remove,
);

// News
router.get("/news", news.list);
router.get("/news/:id", news.get);
router.post("/news", requirePermission("news"), news.create);
router.put("/news/:id", requirePermission("news"), news.update);
router.delete("/news/:id", requirePermission("news"), news.remove);

// Events
router.get("/events", events.list);
router.get("/events/:id", events.get);
router.post("/events", requirePermission("events"), events.create);
router.put("/events/:id", requirePermission("events"), events.update);
router.delete("/events/:id", requirePermission("events"), events.remove);

// Principal Officers
router.get("/principal-officers", principalOfficers.list);
router.get("/principal-officers/:id", principalOfficers.get);
router.post("/principal-officers", requirePermission("principal-officers"), principalOfficers.create);
router.put("/principal-officers/:id", requirePermission("principal-officers"), principalOfficers.update);
router.delete("/principal-officers/:id", requirePermission("principal-officers"), principalOfficers.remove);

// Faculties
router.get("/faculties", faculties.list);
router.get("/faculties/:id", faculties.get);
router.post("/faculties", requirePermission("faculties"), faculties.create);
router.put("/faculties/:id", requirePermission("faculties"), faculties.update);
router.delete("/faculties/:id", requirePermission("faculties"), faculties.remove);

// Gallery
router.get("/gallery", gallery.list);
router.get("/gallery/:id", gallery.get);
router.post("/gallery", requirePermission("gallery"), gallery.create);
router.put("/gallery/:id", requirePermission("gallery"), gallery.update);
router.delete("/gallery/:id", requirePermission("gallery"), gallery.remove);

// Site settings
router.get("/settings", settings.getAll);
router.put("/settings/:key", requirePermission("settings"), settings.put);

// Section pages (the informational pages rendered by SectionPage on the site)
router.get("/pages", pages.list);
router.get("/pages/:id", pages.get);
router.post("/pages", requirePermission("pages"), pages.create);
router.put("/pages/:id", requirePermission("pages"), pages.update);
router.delete("/pages/:id", requirePermission("pages"), pages.remove);

// Staff directory
router.get("/staff", staff.list);
router.get("/staff/:id", staff.get);
router.post("/staff", requirePermission("staff"), staff.create);
router.post("/staff/import", requirePermission("staff"), staff.importMany);
router.put("/staff/:id", requirePermission("staff"), staff.update);
router.delete("/staff/:id", requirePermission("staff"), staff.remove);

// Departments
router.get("/departments", departments.list);
router.get("/departments/:id", departments.get);
router.post("/departments", requirePermission("departments"), departments.create);
router.put("/departments/:id", requirePermission("departments"), departments.update);
router.delete("/departments/:id", requirePermission("departments"), departments.remove);

// Documents (reports & downloads)
router.get("/documents", documents.list);
router.get("/documents/:id", documents.get);
router.post("/documents", requirePermission("documents"), documents.create);
router.put("/documents/:id", requirePermission("documents"), documents.update);
router.delete("/documents/:id", requirePermission("documents"), documents.remove);

// Inaugural lectures
router.get("/lectures", lectures.list);
router.get("/lectures/:id", lectures.get);
router.post("/lectures", requirePermission("lectures"), lectures.create);
router.put("/lectures/:id", requirePermission("lectures"), lectures.update);
router.delete("/lectures/:id", requirePermission("lectures"), lectures.remove);

// Webinars
router.get("/webinars", webinars.list);
router.get("/webinars/:id", webinars.get);
router.post("/webinars", requirePermission("webinars"), webinars.create);
router.put("/webinars/:id", requirePermission("webinars"), webinars.update);
router.delete("/webinars/:id", requirePermission("webinars"), webinars.remove);

// Announcements
router.get("/announcements", announcements.list);
router.get("/announcements/:id", announcements.get);
router.post("/announcements", requirePermission("announcements"), announcements.create);
router.put("/announcements/:id", requirePermission("announcements"), announcements.update);
router.delete("/announcements/:id", requirePermission("announcements"), announcements.remove);

// Roles — the permission catalogue plus each role's grants. Reading it needs
// the Users permission; changing roles is Super Admin only.
router.get("/roles", auth.requirePermission("users"), roles.list);
router.post("/roles", auth.requireAdmin, roles.create);
router.put("/roles/:id", auth.requireAdmin, roles.update);
router.delete("/roles/:id", auth.requireAdmin, roles.remove);

// Enquiries — the public contact and admissions forms post here; reading and
// triaging them is an editor task.
router.post("/messages", messages.submitLimiter, messages.create);
router.get("/messages", requirePermission("messages"), messages.list);
router.get("/messages/:id", requirePermission("messages"), messages.get);
router.put("/messages/:id", requirePermission("messages"), messages.update);
router.delete("/messages/:id", requirePermission("messages"), messages.remove);

// Postgraduate programme catalogue (Public site → Postgraduate page).
router.get("/programmes", programmes.list);
router.get("/programmes/:id", programmes.get);
router.post("/programmes", requirePermission("postgraduate-programmes"), programmes.create);
router.put("/programmes/:id", requirePermission("postgraduate-programmes"), programmes.update);
router.delete("/programmes/:id", requirePermission("postgraduate-programmes"), programmes.remove);

// Research & publications
router.get("/publications", publications.list);
router.get("/publications/:id", publications.get);
router.post("/publications", requirePermission("publications"), publications.create);
router.put("/publications/:id", requirePermission("publications"), publications.update);
router.delete("/publications/:id", requirePermission("publications"), publications.remove);

// Institutional repository
router.get("/repository", repository.list);
router.get("/repository/:id", repository.get);
router.post("/repository", requirePermission("repository"), repository.create);
router.put("/repository/:id", requirePermission("repository"), repository.update);
router.delete("/repository/:id", requirePermission("repository"), repository.remove);

// University Library — the catalogue, e-resources, branches and services shown
// on the library subdomain.
router.get("/library/books", libraryBooks.list);
router.get("/library/books/:id", libraryBooks.get);
router.post("/library/books", requirePermission("library-books"), libraryBooks.create);
router.put("/library/books/:id", requirePermission("library-books"), libraryBooks.update);
router.delete("/library/books/:id", requirePermission("library-books"), libraryBooks.remove);

router.get("/library/e-resources", libraryEResources.list);
router.get("/library/e-resources/:id", libraryEResources.get);
router.post("/library/e-resources", requirePermission("library-e-resources"), libraryEResources.create);
router.put("/library/e-resources/:id", requirePermission("library-e-resources"), libraryEResources.update);
router.delete(
  "/library/e-resources/:id",
  requirePermission("library-e-resources"),
  libraryEResources.remove,
);

router.get("/library/branches", libraryBranches.list);
router.get("/library/branches/:id", libraryBranches.get);
router.post("/library/branches", requirePermission("library-branches"), libraryBranches.create);
router.put("/library/branches/:id", requirePermission("library-branches"), libraryBranches.update);
router.delete("/library/branches/:id", requirePermission("library-branches"), libraryBranches.remove);

router.get("/library/services", libraryServices.list);
router.get("/library/services/:id", libraryServices.get);
router.post("/library/services", requirePermission("library-services"), libraryServices.create);
router.put("/library/services/:id", requirePermission("library-services"), libraryServices.update);
router.delete("/library/services/:id", requirePermission("library-services"), libraryServices.remove);

// Uploads
//
// GET /files/:name serves a file back out of the StoredFile table. Public, so
// the site can render images and lecture PDFs without a token; the name embeds
// a timestamp and is not guessable.
router.get("/files/:name", uploads.getFile);
router.post("/uploads", requirePermission("documents"), uploads.parseUpload, uploads.put);
// Grants the browser a token to upload straight to Vercel Blob, sidestepping
// the serverless request-body limit. Falls back to /uploads when unavailable.
router.post("/uploads/client", requirePermission("documents"), uploads.clientUploadToken);
router.post(
  "/uploads/document",
  requirePermission("documents"),
  uploads.parseDocumentUpload,
  uploads.putDocument,
);

// Users — accounts and roles, so Super Admin only.
router.get("/users", auth.requireAdmin, users.list);
router.get("/users/:id", auth.requireAdmin, users.get);
router.post("/users", auth.requireAdmin, users.create);
router.put("/users/:id", auth.requireAdmin, users.update);
router.delete("/users/:id", auth.requireAdmin, users.remove);

// --------------------------------------------------------- Hostel portal
// Student accounts
router.post(
  "/hostel/auth/register",
  studentAuth.loginLimiter,
  studentAuth.register,
);
router.post("/hostel/auth/login", studentAuth.loginLimiter, studentAuth.login);
router.get("/hostel/auth/me", studentAuth.requireStudent, studentAuth.me);

// Public hostel catalogue
router.get("/hostels", hostel.listHostels);

// Student self-service
router.get(
  "/hostel/applications/mine",
  studentAuth.requireStudent,
  hostelApplications.listMine,
);
router.post(
  "/hostel/applications",
  studentAuth.requireStudent,
  hostelApplications.createMine,
);
router.get(
  "/hostel/payments/mine",
  studentAuth.requireStudent,
  hostelPayments.listMine,
);
router.post(
  "/hostel/payments",
  studentAuth.requireStudent,
  hostelPayments.createMine,
);
router.get(
  "/hostel/maintenance/mine",
  studentAuth.requireStudent,
  maintenance.listMine,
);
router.post(
  "/hostel/maintenance",
  studentAuth.requireStudent,
  maintenance.createMine,
);

// Staff — hostels, rooms and beds
router.get("/hostels/:id", requirePermission("staff"), hostel.getHostel);
router.post("/hostels", requirePermission("staff"), hostel.createHostel);
router.put("/hostels/:id", requirePermission("staff"), hostel.updateHostel);
router.delete("/hostels/:id", requirePermission("staff"), hostel.removeHostel);

router.get("/rooms", requirePermission("staff"), hostel.listRooms);
router.post("/rooms", requirePermission("staff"), hostel.createRoom);
router.put("/rooms/:id", requirePermission("staff"), hostel.updateRoom);
router.delete("/rooms/:id", requirePermission("staff"), hostel.removeRoom);

router.get("/beds", requirePermission("staff"), hostel.listBeds);
router.post("/beds", requirePermission("staff"), hostel.createBed);
router.put("/beds/:id", requirePermission("staff"), hostel.updateBed);
router.delete("/beds/:id", requirePermission("staff"), hostel.removeBed);

// Staff — applications, payments, maintenance
router.get("/hostel-applications", requirePermission("staff"), hostelApplications.list);
router.get("/hostel-applications/:id", requirePermission("staff"), hostelApplications.get);
router.put("/hostel-applications/:id", requirePermission("staff"), hostelApplications.update);
router.delete(
  "/hostel-applications/:id",
  requirePermission("staff"),
  hostelApplications.remove,
);

router.get("/hostel-payments", requirePermission("staff"), hostelPayments.list);
router.put("/hostel-payments/:id", requirePermission("staff"), hostelPayments.update);
router.delete("/hostel-payments/:id", requirePermission("staff"), hostelPayments.remove);

router.get("/maintenance", requirePermission("staff"), maintenance.list);
router.put("/maintenance/:id", requirePermission("staff"), maintenance.update);
router.delete("/maintenance/:id", requirePermission("staff"), maintenance.remove);

module.exports = router;
