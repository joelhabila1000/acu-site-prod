# Deploying on Hostinger

This stack is one long-running Node process plus a PostgreSQL database:

| Piece | What it is | Where it runs |
| --- | --- | --- |
| Public site | static `dist/` built by Vite | served by the API process (already wired) |
| API + admin | Express + Prisma (Node) | the same Node process |
| Database | MySQL (Hostinger); the app also ran PostgreSQL/Neon previously | 127.0.0.1:3306 |
| Uploads | images/PDFs on disk | a persistent folder outside the repo |

The Express app already serves the built SPA and falls back to `index.html`, so
**one Node process serves the whole site** — no separate web hosting needed.

> **Migrating an existing install from Neon?** See
> [MIGRATION-MYSQL.md](MIGRATION-MYSQL.md) first — it covers the data move,
> verification and rollback. This file assumes a fresh MySQL target.

---

## 0. Which Hostinger product do you have?

| Product | Can it run this? | What to do |
| --- | --- | --- |
| **Business web / Cloud hosting** (Node.js app) | **Yes** | hPanel → **Web Apps** → Node.js. Deploy from the GitHub repo; see §0b. |
| **VPS** (KVM, root SSH) | **Yes** | Follow this guide end to end — gives you full control of `UPLOAD_DIR`. |
| **Plain web hosting (PHP only)** | **No** | This app needs a Node process. Move to Business/Cloud or a VPS. |

On a VPS: check for SSH and root (`sudo`). Everything in §1–§9 assumes an Ubuntu
VPS.

---

## 0b. Managed Node hosting (Business / Cloud) — the important part

Hostinger's Web Apps feature runs this app without you administering a server:
connect the repo, set the build command and entry file, set env vars, deploy.

**Deploy settings**

| Field | Value |
| --- | --- |
| Root directory | `/` (repo root) |
| Build command | `npm run build:hostinger` |
| Output directory | `dist` |
| Entry file | `server/src/index.js` |

`npm run build:hostinger` is exactly `npm install --include=dev &&
npm --prefix server install && npm --prefix server run build && vite build`.

Two parts of that matter:

- `--include=dev`: `vite` is a devDependency, and an install run with
  `NODE_ENV=production` skips it, so the build fails with `vite: not found`.
- `npm --prefix server run build` runs `server/scripts/generate-client.js`,
  which generates the Prisma client **and checks the files are really there**.
  Some npm versions (npm 10+ with install scripts disabled) print
  "✔ Generated Prisma Client" and still leave a ~2 KB un-initialised stub.
  The server then crashes on its first database import — before it binds a
  port — and the web server answers `/api` with its own 404 page, which the
  browser reports as "the API is unreachable". The build now fails loudly
  instead of deploying that.

> **The site must run as a Node.js Web App, not a static website.** If the
> panel was set up as a static site, it serves `dist/` over Apache and
> `/api/*` is a 404 — no code change can fix that, because nothing is
> listening for it. The tell: `/api/health` returns Hostinger's 404 page
> while `/` returns your React app.

**Uploads will be deleted on every deploy unless you act.** This is the one real
trap. Hostinger builds each deployment into `hbuilds/versions/{build-id}/` and
then repoints `hbuilds/current` at it, removing the old version. Anything
written inside the app directory — including the default `<app>/uploads` — is
gone on the next push. `hbuilds/` and `public_html` are explicitly not editable
and are overwritten.

So set `UPLOAD_DIR` to a folder **outside** the deployed build, e.g.

```ini
UPLOAD_DIR="/home/{username}/domains/{domain}/uploads"
```

Create it first (File Manager or SSH) and add the var in the Web App's
environment variables. If `UPLOAD_DIR` is unset in production the server now
warns about this at startup.

Also set `PUBLIC_BASE_URL` to the site origin, and leave
`BLOB_READ_WRITE_TOKEN` **unset** — with no Blob store, uploads go straight to
`UPLOAD_DIR`.

> Hostinger's Node processes are stopped after a period without traffic and
> restarted on the next request. That is fine for this app, but a cold start
> reconnects to the database — keep the Neon connection string pooled.

---

## 1. What you need before starting

- Domain pointed at the VPS (A record) — or use the VPS IP first.
- A database. **Neon (current) can stay**; the app does not care where Postgres
  lives. If you prefer everything on Hostinger, install Postgres on the VPS
  (step 3b) instead of using Neon.
- The repo on GitHub (`origin/main`), since deploys pull from it.

Node **22 LTS** or newer is required by Vite 8.

---

## 2. Server setup

```bash
# as root
apt update && apt upgrade -y
apt install -y curl git nginx

# Node 22 LTS
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt install -y nodejs
node -v      # v22.x
```

Create a dedicated user so the app does not run as root:

```bash
adduser --disabled-password --gecos "" acu
usermod -aG www-data acu
su - acu
```

Clone the project:

```bash
git clone https://github.com/joelhabila1000/acu-site-prod.git ~/acu
cd ~/acu
```

---

## 3. Database

The schema targets **MySQL**. On Hostinger, create it in hPanel → Databases →
MySQL Databases and use the `127.0.0.1` host (Node resolves `localhost` to `::1`,
which the database user is not granted).

For a fresh database:

```bash
cd server
npx prisma migrate deploy    # or: mysql -u USER -p DBNAME < prisma/baseline-mysql.sql
```

Moving an existing Neon database? Use [MIGRATION-MYSQL.md](MIGRATION-MYSQL.md) —
it exports, imports and verifies, and keeps Neon as the rollback source.

Then seed a fresh install only (step 6).

---

## 4. Environment file

Create `~/acu/server/.env` (never commit it):

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

```ini
# MySQL (Hostinger). 127.0.0.1, not localhost — see step 3.
DATABASE_URL="mysql://USER:PASSWORD@127.0.0.1:3306/DBNAME"

# REQUIRED: the API refuses to start without a real value.
AUTH_SECRET="<the long random string>"

# The site origin(s) allowed to call the API.
CORS_ORIGINS="https://acu.edu.ng,https://www.acu.edu.ng"

# Public base URL of the API so uploaded files resolve absolutely.
PUBLIC_BASE_URL="https://acu.edu.ng"

# Behind nginx: needed for correct client IPs and rate limiting.
TRUST_PROXY=true

# Uploads must live outside the repo so deploys don't wipe them.
UPLOAD_DIR="/home/acu/uploads"

# Optional: only when using Vercel Blob instead of disk.
# BLOB_READ_WRITE_TOKEN="vercel_blob_rw_..."

# Node listens here; nginx proxies to it.
PORT=4000
```

```bash
mkdir -p /home/acu/uploads
chmod 755 /home/acu/uploads
```

> `UPLOAD_HARD_MAX_MB` defaults to 100 (the inaugural-lecture proceedings cap).
> If you change it, also raise nginx's `client_max_body_size` (step 6).

---

## 5. Build

```bash
cd ~/acu
npm install --include=dev        # vite is a devDependency — do not let NODE_ENV strip it
npm --prefix server install      # prisma runs `generate` on postinstall
npm run build                    # writes dist/
cd server
npx prisma db push               # create/update tables
```

First deploy only — this **overwrites every setting** with the seed values:

```bash
npm run seed        # roles, admin user, settings, content
npm run seed:pages  # the informational pages (safe to re-run; never overwrites admin edits)
npm run sync:nav    # only needed if you later change nav in the seed files
```

> Re-run `npm run seed` only on a fresh database: it resets settings, including
> anything changed in the admin.

---

## 6. Run it as a service + nginx

### systemd

Create `/etc/systemd/system/acu.service`:

```ini
[Unit]
Description=ACU website + API
After=network.target

[Service]
User=acu
WorkingDirectory=/home/acu/acu/server
ExecStart=/usr/bin/node src/index.js
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now acu
sudo systemctl status acu      # should say active (running)
```

The app listens on `127.0.0.1:4000` (or all interfaces — nginx proxies to it).

### nginx

`/etc/nginx/sites-available/acu`:

```nginx
server {
    listen 80;
    server_name acu.edu.ng www.acu.edu.ng;

    # Large PDF uploads: must be >= UPLOAD_HARD_MAX_MB. Keep both in step.
    client_max_body_size 100m;

    location / {
        proxy_pass         http://127.0.0.1:4000;
        proxy_http_version 1.1;
        proxy_set_header   Host              $host;
        proxy_set_header   X-Real-IP         $remote_addr;
        proxy_set_header   X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header   X-Forwarded-Proto $scheme;
        proxy_read_timeout 120s;
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/acu /etc/nginx/sites-enabled/acu
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
```

### SSL

```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d acu.edu.ng -d www.acu.edu.ng
```

Certbot edits the nginx config to redirect 80 → 443 and renews automatically.

---

## 7. DNS and the library subdomain

- Point `acu.edu.ng` and `www` at the VPS IP (A records).
- The same app serves the library shell at `/library`; for
  `library.acu.edu.ng`, add an A record to the **same IP** and add the origin to
  `CORS_ORIGINS`.

---

## 8. First login

- Visit `https://acu.edu.ng/admin`
- The admin account is created by `npm run seed` with **no default password**.
  Seed with a password you choose:

  ```bash
  cd server
  ADMIN_PASSWORD='a-strong-password' npm run seed
  ```

  Without `ADMIN_PASSWORD`, the seed prints a randomly generated password to the
  console once — save it, then sign in with username `admin` (the email
  `admin@acu.edu.ng` works too) and that password.
- Change the password under **Users & Roles** after signing in.

If the site you are replacing already has an admin account, do **not** run
`npm run seed` against it. The seed never resets an existing admin's password,
but it does overwrite every site setting and reload the sample content.

**Before blaming the login form, run the probe.** It is read-only and works
against any host, including the live one:

```bash
cd server
node scripts/probe-login.js https://acu.edu.ng
# add credentials to also exercise a real sign-in:
node scripts/probe-login.js https://acu.edu.ng 'your-admin-password'
```

It checks that `/api/health` and every auth path answer JSON, that an unknown
`/api` path is a JSON 404 rather than `index.html`, that a wrong password is a
401 and not a hang, and (with a password) that a real sign-in returns a token
that a protected route accepts.

---

## 9. Deploying updates

```bash
cd ~/acu
git pull
npm install --include=dev
npm --prefix server install
npm run build
cd server && npx prisma db push
sudo systemctl restart acu
```

- Only run `seed` / `seed:pages` / `sync:nav` when the update says so — they
  write content into the database.
- Uploads are untouched because they live in `UPLOAD_DIR`, outside the repo.

---

## 10. Things that commonly bite

| Symptom | Cause |
| --- | --- |
| `AUTH_SECRET is not set` on start | `.env` missing or still the placeholder. |
| `vite: not found` at build | installed with `NODE_ENV=production`; use `npm install --include=dev`. |
| 404 on refresh at `/sustainability` | `dist/` missing, so the SPA fallback is not registered — run `npm run build`. |
| Uploads vanish after a deploy | `UPLOAD_DIR` points inside the repo. On managed Node hosting every deploy replaces the app directory (see §0b). |
| `UPLOAD_DIR is not set` warning at startup | Production started without `UPLOAD_DIR`; uploads are going into the deployed code and will not survive a redeploy. |
| Upload fails: "The file store rejected this upload…" | `BLOB_READ_WRITE_TOKEN` is set to a store that is suspended/deleted, and `VERCEL` is set (no disk fallback). Unset the token to use disk. |
| Upload succeeds but the image 404s | The API host and site host differ — set `PUBLIC_BASE_URL`, or proxy `/uploads` to Node. |
| An upload POST returns HTML | Apache rewrote `/api/…` to `index.html`; `dist/.htaccess` is stale — rebuild so the `/api` and `/uploads` passthrough rules ship. |
| Admin login says "The API is not reachable" | `/api` is being answered by the SPA, not Node. Check the probe first: `curl -i https://<host>/api/health` — JSON means the API is in the path; HTML means the Node process is down or `/api` is not proxied to it. |
| `curl /api/health` returns HTML | Node is not running or not routed. Look at the process log for a startup crash (usually `AUTH_SECRET`/`DATABASE_URL`) and confirm `/api` is forwarded to the Node port. |
| `/` loads but every `/api/*` is a 404 | The project is deployed as a **static website**, not a Node.js Web App — Apache is serving `dist/` and nothing answers `/api`. Recreate the app as Node with entry `server/src/index.js`. |
| Log says `@prisma/client did not initialize yet` | The install skipped Prisma's postinstall, leaving a stub client. `npm run build` now regenerates and verifies it; if you see this, the build step was skipped — use the deploy build command from §0b. |
| Sign-in returns "The database is not reachable" | The API is up but its DB is not. The startup log names the cause; the common one is a `DATABASE_URL` whose protocol does not match `provider` in `prisma/schema.prisma` (it is `mysql` — a leftover `postgresql://` Neon URL fails this way). |
| `The column …Event.zoomMeetingId does not exist` | The deploy shipped code that reads the new Event live columns before `prisma db push` ran. The API now serves events without them so the site stays up; add them with `npm run sync:live-columns -- --apply` in `server/` (or `npx prisma db push`). |
| `.env` values are ignored on startup | The process cwd is not `server/`. `server/src/loadEnv.js` loads `server/.env` and the repo-root `.env` by absolute path, so start the app through `server/src/index.js`. |
| Large PDFs fail with 413 | nginx `client_max_body_size` below the app's limit. |
| Everyone shares one rate-limit bucket | `TRUST_PROXY` not set. |
| CORS errors in the console | site origin missing from `CORS_ORIGINS`. |
| Admin login 500s | schema not pushed — `npx prisma db push` in `server/`. |
| `Access denied for user '...'@'::1'` | `DATABASE_URL` uses `localhost`; use `127.0.0.1`. |
| `Unknown argument 'mode'` | A `mode: "insensitive"` survived; invalid on the MySQL client. |
| Database unreachable intermittently | Neon suspends idle endpoints; retry, or use MySQL on the host. |

---

## 11. Old Vercel files

`vercel.json` and `api/` are only used by the Vercel deployment. They are
harmless on Hostinger and can be deleted once this deploy is confirmed.

## 12. Moving off Vercel — checklist

The live site still runs on Vercel, where the filesystem is read-only and the
Blob store is suspended, so uploads there fail by design. On Hostinger they work
from disk. In order:

1. **Deploy** the app to the Node.js Web App (§0b) and confirm the site loads.
2. **Set `UPLOAD_DIR`** to a persistent folder outside the app directory, and
   leave `BLOB_READ_WRITE_TOKEN` unset.
3. **Copy the existing uploads** into `UPLOAD_DIR` — the local `uploads/` folder
   (28 files) covers the rows that still have a disk original.
4. **Repoint the admin links** if any still point at the Vercel host, and set
   `CORS_ORIGINS` / `PUBLIC_BASE_URL` to the new origin.
5. **Drop the image mask**: once no page references the blocked Blob host, build
   with `VITE_DEAD_IMAGE_HOSTS=` (empty) so restored photographs render. See
   `.env.example`.
6. **Keep Neon** — `DATABASE_URL` does not change, and Postgres is not available
   on Hostinger's shared/Cloud plans anyway.

Rows whose images only exist on the suspended Blob store cannot be recovered by
migrating; those need re-uploading through the admin.
