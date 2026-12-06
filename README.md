# Ajayi Crowther University — ACU Website (Vite + React)

This repository contains the ACU, Oyo website and the small CMS that powers it.
Everything runs locally: the site, the API and the database.

**Live repository:** https://github.com/joelhabila1000/acu-site-prod

## What's in here

| Piece | Where | Runs on |
| --- | --- | --- |
| Public site | `src/` (React + Vite, builds to `dist/`) | http://localhost:5173 |
| API + admin CMS | `server/` (Express + Prisma) | http://localhost:4000 |
| Database | MySQL (Hostinger) | `DATABASE_URL` in `server/.env` |
| Image uploads | `uploads/` (served at `/uploads/...`) | local disk |

## Running locally

You need **Node 20+** and a **MySQL** database.

### 1. Install dependencies

```bash
npm install --include=dev
cd server && npm install
```

> Use `--include=dev`. If `NODE_ENV=production` is set in your shell, npm
> silently skips dev dependencies and `vite` will be missing.

### 2. Point at a database

The app runs on **MySQL** — locally any MySQL/MariaDB server, and in production
the Hostinger database configured in [server/.env](server/.env). Set
`DATABASE_URL` there; see [server/.env.example](server/.env.example) for the
format. Use `127.0.0.1` rather than `localhost`, because Node resolves
`localhost` to the IPv6 loopback `::1` which the database user is usually not
granted.

Coming from the old Neon/PostgreSQL setup? Read
[MIGRATION-MYSQL.md](MIGRATION-MYSQL.md).

### 3. Create the tables and load the starting content

```bash
cd server
npx prisma db push
npm run seed
```

`db push` creates the schema; `seed` loads settings, faculties, principal
officers, news & events and the admin user. Both are safe to re-run.

### 4. Run everything

```bash
npm run dev
```

That starts both processes together:

- Site — http://localhost:5173
- API — http://localhost:4000

Use `npm run dev:site` or `npm run dev:api` to run just one.

## Admin

Go to http://localhost:5173/admin and sign in with a username and password.

There is no built-in default password. `npm run seed` creates the account
`admin` with either:

- the password in the `ADMIN_PASSWORD` environment variable, if you set one, or
- a randomly generated password, printed **once** to the console when the
  account is created.

```bash
cd server
ADMIN_PASSWORD='choose-something-strong' npm run seed
```

Leave `ADMIN_PASSWORD` unset and copy the generated password from the seed
output instead. Re-running the seed never changes the password of an admin that
already exists, so a fresh seed cannot hand the account to anyone.

Every account can have a username set in **Users & Roles**; leave it blank to
sign in with the email address instead. Both work, so an account without a
username still signs in normally.

Change the password under **Users & Roles** after the first sign-in.

## University Library (library.acu.edu.ng)

The University Library is a full library website — a searchable catalogue,
electronic resources, branches and opening hours, services, and an enquiry /
book-request form — served on its own subdomain from this same codebase and API.

- **Subdomain:** `library.acu.edu.ng` (add it as a domain on the same host as the
  site; no second app is needed).
- **Local preview:** open http://localhost:5173/library — the library shell
  renders instead of the university site. To emulate the subdomain, add
  `127.0.0.1 library.localhost` to your hosts file and open
  http://library.localhost:5173 (Vite already allows that host).
- **How it works:** `src/main.jsx` renders `src/library/LibraryApp.jsx` when the
  hostname starts with `library.`, and `/library` on the main domain renders the
  same app via `src/App.jsx`. It shares the API, database and admin.
- **Data & admin:** catalogue records, e-resources, branches and services are
  managed in the admin under **Library Catalogue / E-Resources / Branches /
  Services**, plus **Settings → Library** for the home copy and enquiry email.
  Enquiries from the library form appear in **Enquiries** with the `library`
  source.
- **API:** `GET /api/library/books|e-resources|branches|services` (public),
  writes are editor-only. New models: `LibraryBook`, `LibraryEResource`,
  `LibraryBranch`, `LibraryService`.
- **Seed the library content** (safe to re-run; touches only library data and the
  `library` settings key, unlike `npm run seed`):

```bash
cd server
npx prisma db push
node prisma/seedLibrary.js
```

## Editing content

There are two content files and it matters which one you edit:

- [src/data/content.js](src/data/content.js) — the bundled fallback the site
  uses when the API is unavailable.
- [server/prisma/seedContent.js](server/prisma/seedContent.js) — what the
  database gets seeded with. **The API wins over the fallback**, so run
  `npm run seed` after editing this, or the change won't appear.

Navigation is stored in the database as a setting and is edited in the admin
under **Settings → Navigation**: add, reorder and remove menus and their links,
or give a menu dropdown links or mega-menu columns. Use a site path
(`/admissions`), a full URL for another site, or `#` while a page is not ready
(`#` items render as plain text). Leaving a menu's URL blank makes it a heading
that opens on hover or tap.

The content files above still hold the starting values, but `npm run seed` and
`npm run sync:nav` overwrite the database copy — treat them as fresh-database
setup, not as a way to edit the live menu.

Every informational page (Admissions, Student Life, Student Services, Resources,
Research, News) is editable from **Pages** in the admin: title, breadcrumb, intro
text, sections (heading, paragraphs, bullet points), key facts, buttons, a call
to action and an optional downloadable file. The pages live in the database;
`src/data/sectionPages.json` is both the bundled fallback and the seed source.
On a new database run `npm run seed:pages` (from `server/`) to create them — it
only adds pages that are missing, so edits made in the admin are never
overwritten.

The **Sustainability** page is fully editable from the admin:

- **Settings → Sustainability** — hero slides, intro copy, statistics, the 17-goal
  section, priority goals, university contributions, initiatives, impact stories,
  campus gallery, collaborators, commitments and the get-involved cards.
- **Documents & Reports** — upload PDFs, Word or Excel files that visitors can
  download. They appear in the **Reports & Documents** section of the page, which
  only renders once at least one document exists.
- **Staff Directory** — every staff record is either **academic** (teaching) or
  **non-academic**. Academic staff sit in a faculty and department; non-academic
  staff (ICT, bursary, bookshop…) use the **Unit / section** field instead. The
  public directory shows them as separate groups with a filter for each. New
  records default to *academic*, so set the type explicitly for support staff.
- **Departments** — create these before assigning them to staff; the picker on
  the staff form reads from here.

Edits are saved to the database and appear on the site immediately.

## Live event streaming (Zoom)

An event can carry a live stream that appears on the site and switches itself on
at the scheduled time. In the admin under **Events**, set any of:

- **Zoom meeting number** and **Zoom passcode** — from the Zoom invite. With the
  server's Zoom SDK credentials configured, the event page plays the meeting
  inline (Zoom Meeting SDK, component view).
- **Zoom join link** — the `https://zoom.us/j/…` URL. Used for the “Join in
  Zoom” button and on mobile, where the inline player is not supported. Set at
  least this to enable more than a plain event.
- **Fallback player embed URL** — optional YouTube Live / Vimeo / HLS link, if
  the stream is relayed there instead of embedded with Zoom.
- **Live status** — `auto` (the default) goes live at the event's date + start
  time and offline at the end time (all day when no end time is set); `on`
  forces it live now (e.g. the stream started early); `off` hides the player.

Times are read as University wall-clock time (WAT, UTC+1). While an event is
live, a pulsing **LIVE** badge appears on its cards and detail page and the
player mounts automatically; it all turns off by itself when the window ends.

To enable the inline Zoom player, create a **Meeting SDK** app at
https://marketplace.zoom.us and set in `server/.env`:

```bash
ZOOM_SDK_CLIENT_ID="your_client_id"
ZOOM_SDK_CLIENT_SECRET="your_client_secret"
```

The secret stays on the server — the browser asks
`/api/events/:id/zoom-signature` for a short-lived JWT. The SDK itself is loaded
at runtime from Zoom's CDN (it pins React 18 and cannot be bundled with this
React 19 app); the CSP in `vercel.json` and `server/src/app.js` allows it.
Without credentials the site still works and event pages fall back to the
“Join in Zoom” button.

> Careful: `npm run seed` **overwrites every setting** with the values in the
> seed files, including anything you changed in the admin. Only run it on a
> fresh database, or when you actually want to reset the content.

## Scripts

| Command | Does |
| --- | --- |
| `npm run dev` | API + site together |
| `npm run dev:site` | Vite dev server only |
| `npm run dev:api` | API only |
| `npm run build` | Production build into `dist/` |
| `npm run preview` | Preview the production build |
| `npm run lint` | oxlint |
| `npm run seed` | (in `server/`) reload starting content |

## Forms

Contact and Admissions forms do client-side validation only. Connect the
handlers in [src/pages/Admissions.jsx](src/pages/Admissions.jsx) and
[src/pages/Contact.jsx](src/pages/Contact.jsx) to a backend or form service
before accepting real submissions.

## Going live

See [DEPLOY.md](DEPLOY.md) for the Hostinger deployment guide.
