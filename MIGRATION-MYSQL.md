# Neon PostgreSQL → Hostinger MySQL

The application now runs on MySQL. This is the operator's guide: how the
migration was done, how to repeat it, and what to do on Hostinger.

Neon has **not** been modified and is never written to by anything here. It stays
as the rollback source until you delete the project yourself.

---

## 0. What changed in the code

| File | Change |
|---|---|
| `server/prisma/schema.prisma` | `provider = "mysql"`; 34 `@db.Text` → `@db.LongText`; 14 URL fields and 9 long title fields → `@db.VarChar(512)` |
| `server/prisma/legacy-postgres.prisma` | Verbatim snapshot of the old Postgres schema, for producing another dump |
| `server/src/controllers/auth.js` | removed 2 `mode: "insensitive"` |
| `server/src/controllers/libraryBooks.js` | removed 5 |
| `server/src/controllers/libraryEResources.js` | removed 3 |
| `server/src/controllers/transcriptApplications.js` | removed 8 |
| `server/scripts/preflight-audit.cjs` | **new** — read-only audit of the source DB |
| `server/scripts/export-postgres.js` | **new** — dumps every table to NDJSON + manifest |
| `server/scripts/import-mysql.js` | **new** — loads the NDJSON into MySQL |
| `server/scripts/verify-migration.js` | **new** — compares source and target row by row |
| `server/prisma/baseline-mysql.sql` | **new** — complete `CREATE TABLE` script for a fresh DB |
| `server/package.json` | added `db:preflight`, `db:export`, `db:import`, `db:verify`, `db:baseline` |
| `.gitignore` | added `.migration/` |

No model, field, relation, API route or frontend file was renamed. The frontend
is untouched — it never knew which database it was talking to.

### Why the schema edits were necessary

- **`@db.Text` is valid MySQL** — it maps to `TEXT`, capped at **64 KB**. The
  schema validates, so truncation would only surface as a cut-off article later.
  Content, abstracts, biographies and message bodies are now `LONGTEXT`.
- **Plain `String` becomes `VARCHAR(191)` on MySQL.** The audit measured real
  data: `InauguralLecture.fileUrl` was already **200 characters** — it would have
  been silently truncated. URL and long-title fields are now `VARCHAR(512)`.
- **`mode: "insensitive"` does not exist on the MySQL connector** — it throws at
  query time. Removing it is behaviour-preserving because the database collation
  (`utf8mb4_unicode_ci`) is already case-insensitive. Verified by searching for
  `pharmacy`, `PHARMACY` and `PhArMaCy` and getting identical results.

---

## 1. Before you start

Node 18+ locally. Then, in `server/`:

```bash
npm install
```

`DATABASE_URL` in `server/.env` points at the **target**. Keep the old Neon URL
alongside it for rollback:

```ini
DATABASE_URL="mysql://USER:PASSWORD@srvXXXX.hstgr.io:3306/DBNAME"
DATABASE_URL_LEGACY="postgresql://...neon.tech/neondb?sslmode=require"
```

> Use the **remote hostname** when connecting from your own machine;
> `127.0.0.1` only works from inside Hostinger. Take both the hostname and the
> port from hPanel → Databases → Remote MySQL, not from memory: on the ACU
> account the working remote address was the server's IPv4 (`82.197.82.51`),
> and the `srvNNNN.hstgr.io` form did not resolve. The database user is also
> per-site (`uNNNNNNNNN_name`), and the password is percent-encoded in the URL
> (`&` → `%26`, `>` → `%3E`).

---

## 2. Create the Hostinger database

1. hPanel → **Databases** → **MySQL Databases** → **Create database**.
2. Note the database name, user and password. A user is created automatically.
3. hPanel → **Databases** → **Remote MySQL** → add your IP (for the migration
   only; remove it afterwards).
4. On your own machine: `(Invoke-RestMethod https://api.ipify.org)` (PowerShell).

Two useful facts from Hostinger's docs:

- From a **Node.js app on the same account**, connect to **`127.0.0.1`**, not
  `localhost`. Node resolves `localhost` to `::1`, which the DB user is not
  granted — you get `Access denied for user '...'@'::1'`.
- Remote clients use the hostname shown on the Remote MySQL page, port 3306.

---

## 3. Create the tables

Either:

```bash
cd server
npx prisma migrate deploy        # if a migrations/ folder is present
```

or, on an empty database, apply the generated script directly:

```bash
mysql -h srvXXXX.hstgr.io -u USER -p DBNAME < prisma/baseline-mysql.sql
```

Then confirm: **37 tables** should exist.

---

## 4. Move the data

Three steps, in this order. The export must run **before** `DATABASE_URL` is
switched, because it uses the Postgres client.

```bash
cd server

# 0. Read-only audit of the source: sizes, row counts, max column widths,
#    case-insensitive unique collisions, orphan foreign keys.
npm run db:preflight

# 1. Export every table to server/.migration/*.ndjson + manifest.json.
#    Produces ~240 KB and is also your portable backup.
DATABASE_URL="$DATABASE_URL_LEGACY" npm run db:export

# 2. Point at MySQL and load. Dry run first — it lists what it would insert.
npm run db:import
npm run db:import -- --apply

# 3. Compare source and target row by row (count, ids, checksums).
npm run db:verify
```

`db:verify` prints a table and must end with `PASS: N rows compared`.

### What the import guarantees

- **Explicit ids** on every insert, then `AUTO_INCREMENT` is moved past the
  highest migrated id — so a new row can never collide with an imported one.
- **Timestamps copied exactly** (`createdAt`/`updatedAt` are never regenerated).
- **Password hashes copied byte-for-byte.** bcrypt hashes are portable, so every
  admin and student keeps their existing password. No account is created and no
  password is reset.
- One transaction per table; a failure reports the offending row id.
- **Refuses to duplicate.** Without `--truncate` or `--resume` it aborts if the
  target table already has rows.

Flags:

| Flag | Effect |
|---|---|
| *(none)* | dry run, prints what would happen |
| `--apply` | actually insert |
| `--apply --truncate` | empty each table, then insert (repeatable full load) |
| `--apply --resume` | skip rows whose id already exists (resume a partial run) |

---

## 5. Verify the application

```bash
cd server
npm start                       # API on :4000, reading DATABASE_URL

# in another terminal, from the repo root
npm run dev:site                # Vite on :5173, proxies /api to :4000
```

Sign in at `http://localhost:5173/admin` with your existing credentials.

---

## 6. Deploy to Hostinger

Same as `DEPLOY.md` §0b, with two changes:

| Setting | Value |
|---|---|
| Build command | `npm install --include=dev && npm --prefix server install && npm run build` |
| Output directory | `dist` |
| Entry file | `server/src/index.js` |

Environment variables that must be set in the Web App panel:

```ini
DATABASE_URL="mysql://USER:PASSWORD@127.0.0.1:3306/DBNAME"
AUTH_SECRET="<48 random bytes, hex>"
CORS_ORIGINS="https://your-domain.com"
PUBLIC_BASE_URL="https://your-domain.com"
UPLOAD_DIR="/home/{user}/domains/{domain}/uploads"
UPLOAD_PRIVATE_DIR="/home/{user}/domains/{domain}/uploads-private"
PORT=4000
```

- **`127.0.0.1`**, not `localhost` (see §2).
- **Leave `BLOB_READ_WRITE_TOKEN` unset** — uploads then go to disk.
- **Set `UPLOAD_DIR`** — Hostinger replaces the app directory on every deploy, so
  the default in-repo folder loses every upload on the next push. The server
  warns about this at startup if it is missing.
- Copy `uploads/` and `uploads-private/` to those folders before going live.

Do **not** run `npm run seed` against the migrated database — it overwrites every
setting and reloads sample content.

---

## 7. Rollback

Any time before you delete the Neon project:

1. Restore the Postgres schema: `cp prisma/legacy-postgres.prisma prisma/schema.prisma`
2. `DATABASE_URL="$DATABASE_URL_LEGACY" npx prisma generate`
3. Restart. Neon was never written to, so it is exactly as you left it.

If you have already committed, `git revert` the provider commit first.

---

## 8. Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `Access denied for user '...'@'::1'` | Using `localhost`. Use `127.0.0.1`. |
| `Can't connect to MySQL server` from your machine | Remote MySQL not enabled, or your IP is not allowlisted. |
| `Unknown argument 'mode'` | A `mode: "insensitive"` survived. It is invalid on the MySQL client. |
| Content ends mid-sentence | A column is `TEXT` (64 KB) instead of `LONGTEXT`. Re-check the schema. |
| A long URL was cut at 191 characters | A `String` column kept the default `VARCHAR(191)`. Add `@db.VarChar(512)`. |
| `Duplicate entry ... for key 'slug'` on import | Two rows differ only by case; MySQL's `_ci` collation treats them as equal. Find them with `db:preflight`, resolve manually. |
| Dates shifted by a few hours | The source was exported in local time. `db:export` writes UTC ISO-8601; do not hand-edit the NDJSON. |
| New rows collide with migrated ids | `AUTO_INCREMENT` was not re-synced — re-run `db:import --apply --resume`. |
| Uploads vanish after a deploy | `UPLOAD_DIR` is inside the app directory (see §6). |
| API 500s on every query after switching | `npx prisma generate` not run after the provider change, or `DATABASE_URL` still a Postgres URL. |
| `json_valid` CHECK violation on import | A JSON column contains invalid JSON. `jsonb` is always valid; MariaDB's check is stricter about duplicate keys. |

---

## 9. What was tested, and how

Performed against a real MariaDB 10.6.22 server (the MySQL-compatible engine),
not a mock:

| Check | Result |
|---|---|
| `prisma validate` (mysql) | valid |
| `prisma generate` (mysql) | generated |
| Schema applied to MySQL | 37 tables created |
| Export from Neon | 217 rows, 37 tables |
| Import to MySQL | 217 rows inserted |
| `verify-migration` | **PASS — 217 rows compared across 37 tables**, every checksum matched |
| Read paths (13 endpoints) | 13/13 correct row counts |
| JSON round-trip (sections, programmes, nav, settings) | intact |
| Case-insensitive search (lower/UPPER/MiXeD) | identical results |
| Pagination guards (`limit=abc`, `page=-1`) | 200, no 500s |
| Admin login / wrong password | rejected / works |
| Student token vs admin routes | 401 (no escalation) |
| Draft visibility for anonymous | drafts hidden |
| CRUD (create → read → update → delete) | all pass |
| `AUTO_INCREMENT` after migration | new id 23, past migrated max 22 |
| Uploads (public image, private document) | both work |
| Frontend → Vite proxy → Express → MySQL | 14 news rows rendered |
| `npm run lint` / `npm run build` | 0 errors / build succeeds |

**40 + 10 assertions passed, 0 failed.**

Not tested here, because it needs your account: the actual Hostinger deployment,
the Hostinger MySQL server version, and mail/DNS. §6 is the checklist for those.
