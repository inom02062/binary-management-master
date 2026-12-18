# Binary Management

## Run with npm

The app stores data in local SQLite files and uses an Express backend with Prisma. No external database service is required.

1. Install dependencies with `npm install`.
2. Start the app with `npm run dev`.

This starts one API server at `http://localhost:4000` and the frontend at `http://localhost:3001`. `npm run server` starts only the API server. Both commands use the same SQLite files under `runtime-data/`.

Data reads can use the local cache while the backend is offline, but login and protected actions require a reachable backend and an authenticated session.

### Accounts, roles and security

The server enforces tenant-scoped roles on every API request:

- `SUPERADMIN`: signs in at `/control` to create companies and their initial login, and to enable or disable company access. Each company's activity journal is shown separately in that company's panel and can be cleared individually; platform activity has its own section. It cannot access company business data through the client API.
- `HYPERADMIN`: belongs to exactly one company, manages that company's administrator and observer accounts (including creating them, resetting their passwords, disabling them, and deleting them), and has the same business-data access as an `ADMIN`. It can view and clear only its own company's activity journal. It cannot manage hyper-admin accounts or import/reset company data.
- `ADMIN`: view and manage only their company's buildings, apartments and payments; export their company's data.
- `VIEWER`: read-only access.

The super-admin panel is available at `http://<host>/control`; client accounts use the regular web app at `/`. Each company has a separate SQLite data file under `TENANT_DATA_DIR`; its login is linked to exactly one company. User credentials, sessions and the company registry are kept separately in the platform SQLite database. Client usernames are unique across the platform. Disabling a company revokes its sessions without deleting its data.

The login page includes a six-step interactive company guide in Uzbek, Russian, and English. Open it with the black animated balls or the guide button below the login form.

Sessions are stored server-side and sent in an HttpOnly, `SameSite=Strict` cookie. Sessions expire after eight hours. The server checks the account and company status on every API request; hiding UI controls is only a usability measure. Authenticated Socket.IO connections are also required for live updates. Configure `ALLOWED_ORIGINS` for the exact frontend origins when hosting outside the local Compose setup. Use HTTPS in production.

The old built-in `admin / admin123` credential is disabled. To reset an existing super-admin password, set `RESET_ADMIN_USERNAME` and a unique `RESET_ADMIN_PASSWORD` of at least 5 characters (maximum 72 UTF-8 bytes) in the local Compose `.env`, recreate the server container, then run `docker compose exec -T server node server/reset-admin-password.js`. Remove both reset variables from `.env` and recreate the container afterward. The command revokes existing sessions and writes an audit event. Do not paste the password into chat or commit `.env`.

For an empty platform database, set `BOOTSTRAP_ADMIN_USERNAME` and `BOOTSTRAP_ADMIN_PASSWORD` before starting with npm, or set them in `.env` for Docker Compose. The first account is created as `SUPERADMIN`; no default credentials are generated. Remove those bootstrap variables after successful creation.

In `/control`, create a company and choose the initial hyper-admin's username and password. Super-admins can also create, promote, or demote company accounts, and hyper-admin accounts are listed alongside their company in `/control`. A hyper-admin sees and manages only regular administrator and observer accounts in their own company. Passwords must be at least 5 characters (maximum 72 UTF-8 bytes). Existing `DATABASE_URL` data is retained as the initial company; on startup, its user accounts and audit history are moved to the platform database and the old sessions are revoked. Existing company admins can be promoted to hyper-admin from `/control`. Back up both SQLite database files before upgrading. Administrative events are recorded in `ActivityLog`.

Run the authorization unit tests with `npm test`.

### Database migrations

Development Compose uses `prisma db push` to keep the initial company database in sync. The platform database and each newly created company database use the tracked migration chain. Existing volumes were historically created with `db push` and may have no migration baseline; back up both database locations before switching `NODE_ENV=production`, and baseline the migrations already represented in an existing database before running `prisma migrate deploy`.

### Browser-local data

Offline caches and pending edits are namespaced by the signed-in company, so switching accounts does not send one company's queued changes to another. Legacy mock data in unscoped browser localStorage is not automatically copied into a company database; preserve an export and contact the deployment administrator before moving it.

### Offline behavior and synchronization

The app supports offline edits by queueing operations when the backend is unavailable. Key points:

- When server unreachable, saves (create/update/delete) are stored locally in a pending queue (`localStorage` key `blm_pending_ops`) and applied to the local mock DB for immediate UI responsiveness.
- The app periodically attempts to flush the pending queue to the server (every 10s), and you can trigger manual sync from the header or from System Data → Sync now.
- When syncing, the app sends only the pending operations for the currently signed-in company.
- Requests rejected with `401` or `403` stay in the pending queue and are never treated as successful offline fallbacks.
- After successful sync, pending ops are cleared and frontend refreshes data from that company's SQLite database.

If you see differing data between browsers for the same company, open System Data and use "Sync now" to force pending operations to be uploaded and unified in that company's SQLite database.

## Docker

Provided files:
- `server.Dockerfile` — Dockerfile for the Express + Prisma server
- `frontend.Dockerfile` — Dockerfile for the Vite frontend (dev mode)
- `docker-compose.yml` — Compose file that runs the frontend and API against the shared SQLite files

Quickstart (requires Docker / Docker Compose):

1. Build and start containers:
   - `docker compose up -d`
   If your Docker does not support the `docker compose` plugin, use `docker-compose up --build -d`.

2. The frontend will be available at `http://localhost:3001`, the backend at `http://localhost:4000`, and the super-admin panel at `http://localhost:3001/control`.

Notes:
- Both npm and Compose use `runtime-data/dev.db`, `runtime-data/platform.db`, and `runtime-data/tenants/`. Compose mounts that same host folder at `/data` in the API container, so switching between npm and Docker keeps using the same SQLite databases. The previous Docker `blm_data` volume is left untouched as a backup. Stop one mode before starting the other.
- Compose is configured for a developer workflow (bind mounts so code changes reflect inside containers). For production, change to a multi-stage build that builds static frontend output and runs migrations with `prisma migrate deploy`.
- If Docker is not installed, use `npm install` followed by `npm run dev`.
