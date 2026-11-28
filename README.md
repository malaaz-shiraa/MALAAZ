# MALAZ

MALAZ is a humanitarian assistance platform that connects citizens affected by
disasters or conflicts with aid organizations. The current citizen portal
includes center discovery, Arabic assistance requests, public tracking,
emergency guidance, and an offline-first PWA experience.

The original project requirements are preserved in `plan.pdf`.

## Technology stack

- Frontend: React, Vite, JavaScript, React Router, TanStack Query, and Tailwind CSS
- Backend: Node.js, Express, JavaScript ES modules, Zod, and Pino
- Testing: Vitest, Testing Library, and Supertest
- Tooling: npm, ESLint, Prettier, and Git
- Data: PostgreSQL 16 and Prisma 7
- Offline: Service Worker, Cache Storage, IndexedDB, and server idempotency

## Repository structure

```text
.
├── client/                 React frontend
├── server/                 Express API
├── data/
│   ├── source/             Original datasets when supplied
│   └── schemas/            Dataset schemas after the real data is reviewed
├── docs/
│   └── data-dictionary/    Documentation supplied with the datasets
├── plan.pdf                Original project plan
└── package.json            Root workspace commands
```

Canonical audited datasets are preserved unchanged under `data/source/`.

## Prerequisites

- Node.js 24 or a newer compatible LTS release
- npm 11 or newer

PostgreSQL 16 is required for the backend request and tracking APIs.

## Installation

From the repository root:

```bash
npm install
```

Copy the backend environment example if you want to override its defaults:

```bash
cp server/.env.example server/.env
```

## Run the frontend

```bash
npm run dev:client
```

Open the URL printed by Vite, normally `http://localhost:5173`.

Service workers are intentionally disabled during ordinary Vite development.
Use the production preview to test installation and offline behavior:

```bash
npm run build
npm run preview --workspace client -- --host 127.0.0.1
```

Open the printed localhost URL once online. In browser developer tools, verify
the manifest and registered service worker, then enable Offline mode. Cached
guide and center content is visibly marked as stored rather than live.

Offline citizen submissions are stored temporarily in IndexedDB for up to seven
days and appear under **الطلبات المحفوظة**. They are not received by the NGO
until a server response confirms synchronization. Never clear site data while a
request is pending.

## Run the backend

In a second terminal:

```bash
npm run dev:server
```

The default API address is `http://localhost:3000`.

## Test the health endpoint

With the backend running:

```bash
curl http://localhost:3000/api/v1/health
```

Expected response:

```json
{ "success": true, "message": "MALAZ API is running" }
```

## Quality commands

```bash
npm test
npm run lint
npm run format:check
npm run build
```

Detailed cache, queue, retry, privacy, and browser behavior is documented in
`docs/pwa/offline-architecture.md`.
