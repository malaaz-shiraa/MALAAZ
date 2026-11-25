# MALAZ

MALAZ is a humanitarian assistance platform that will connect citizens affected by disasters or conflicts with aid organizations. This repository currently contains only the Milestone 0 foundation; product features are intentionally not implemented yet.

The original project requirements are preserved in `plan.pdf`.

## Technology stack

- Frontend: React, Vite, JavaScript, React Router, TanStack Query, and Tailwind CSS
- Backend: Node.js, Express, JavaScript ES modules, Zod, and Pino
- Testing: Vitest, Testing Library, and Supertest
- Tooling: npm, ESLint, Prettier, and Git
- Planned for later milestones: PostgreSQL, Prisma, and Playwright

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

No dataset files have been supplied. Do not invent or transform them; place the original files in `data/source/` when they become available.

## Prerequisites

- Node.js 24 or a newer compatible LTS release
- npm 11 or newer

PostgreSQL is not needed for Milestone 0.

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
