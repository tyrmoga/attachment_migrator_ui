# Attachment Migrator UI

Vanilla JS SPA built with Vite. Runs alongside the [backend](https://github.com/tyrmoga/attachment_migrator) to visualise and control Odoo attachment migration.

## What it does

- **Login** — Basic auth against the backend's `POST /api/auth/login`
- **Employees / Contacts tabs** — lists records that have at least one attachment, with checkboxes for batch selection
- **Migrate** — starts a migration for one or more records; the HTTP request returns immediately with a session ID, and progress streams in real-time via SSE
- **Progress bar** — shows live counts of uploaded, failed, and duplicate-detected attachments
- **Failed Jobs tab** — DLQ of failed upload jobs with error messages and Retry / Retry All buttons
- **Duplicates tab** — when a destination record name matches multiple Odoo records, the job pauses here. Pick the correct destination ID from a dropdown and Confirm to retry

## Prerequisites

- Backend server running on port 8500 (or whatever you configure)

## Development

```bash
npm install
npm run dev
```

Vite runs on port 5173. The `vite.config.js` proxies `/api` requests to `http://localhost:8500` (the backend).

## Production build

```bash
npm run build        # outputs to dist/
npm run deploy       # builds + rsyncs dist/ to /var/www/frontend/
```

In production the frontend is served by nginx (or Express), not Vite.
