# DevTrack

**Project and task management for individual workspaces and small teams.** DevTrack combines project progress, task tracking, filters, and member collaboration in a responsive React dashboard backed by an Express API and MongoDB.

> Internship assessment project — Frigga Cloud Labs

## Contents

- [Problem and objectives](#problem-and-objectives)
- [Features](#features)
- [Technology](#technology)
- [Architecture and structure](#architecture-and-structure)
- [Data model](#data-model)
- [API reference](#api-reference)
- [Local setup](#local-setup)
- [Commands](#commands)
- [Testing and build](#testing-and-build)
- [Screenshots and demo](#screenshots-and-demo)
- [Deployment](#deployment)
- [Known limitations and future work](#known-limitations-and-future-work)
- [Code0 AI development experience](#code0-ai-development-experience)

## Problem and objectives

Personal and small-team work can become scattered across project notes, task lists, and status updates. DevTrack provides one place to organize projects, track tasks by status and priority, and see progress. The application demonstrates full-stack CRUD, authentication, database relationships, authorization, search/filtering, and a responsive management interface.

## Features

- Register, sign in, and sign out. Passwords are hashed with bcryptjs; the API issues JWT bearer tokens, which the browser stores in local storage.
- View a dashboard with project/task totals, status and priority summaries, recent work, and quick project/task creation. Dashboard values are loaded from the API's MongoDB data.
- Create, view, edit, and delete projects. Project cards and details show task counts and completion progress.
- Create, view, edit, and delete tasks with descriptions, due dates, `Todo`, `In Progress`, `Review`, or `Done` status, and `Low`, `Medium`, or `High` priority.
- Search task titles and descriptions, and filter by accessible project, status, and priority through API query parameters.
- Invite an already registered user to a project, view members, remove members, and assign/reassign tasks to project members.
- Project owners manage project details and membership. Owners and members can view the project and manage its tasks. Task access is checked through its parent project; removing a member clears their assignments.
- Optional SMTP notifications for invitations, assignments/reassignments, and member removal. Delivery failures are reported by the API and do not undo the underlying operation.
- Responsive sidebar, project views, task list, forms, confirmation prompts, and loading, empty, and error states.
- Idempotent seed scripts for single-user demo data and two-user collaboration demo data, including safe, seed-key-scoped cleanup.

## Technology

| Area | Technology |
| --- | --- |
| Frontend | React 18, Vite, Tailwind CSS v4, React Router, Lucide React |
| API | Node.js, Express 5 |
| Database | MongoDB, Mongoose |
| Authentication | JSON Web Tokens, bcryptjs |
| Email | Nodemailer with configurable SMTP |
| API calls | Browser native `fetch` |
| Tests | Node.js built-in test runner (`node:test`) |
| Load-test tooling | k6 scenario and PowerShell runner in `load-testing/` (execution requires isolated test infrastructure) |

## Architecture and structure

```text
DevTrack/
├── client/
│   └── src/                 React app, shared page components, member UI, styles
├── server/
│   ├── scripts/             Single-user and two-user demo seed scripts
│   ├── src/
│   │   ├── middleware/      Authentication and centralized error responses
│   │   ├── models/          Mongoose User, Project, and Task models
│   │   ├── routes/          Authentication, project, and task API routes
│   │   ├── services/        SMTP notification service
│   │   ├── app.js           Express app and middleware wiring
│   │   ├── domain.js        Shared status, filter, progress, and access helpers
│   │   └── index.js         Environment loading, MongoDB connection, server start
│   └── test/                Unit/domain and MongoDB integration tests
├── load-testing/            k6 scenario, local env template, PowerShell runner
├── .env.example             Safe local configuration template
├── .gitignore
└── package.json             Root development/build scripts
```

The React application currently keeps its main pages and shared UI in `client/src/App.jsx`; `ProjectMembers.jsx` contains the member-management UI. The client calls the `/api` routes with native `fetch`. Express mounts public authentication endpoints and protects project/task routes with JWT middleware. MongoDB operations are scoped to the authenticated user's owned or member projects.

## Data model

- **User** — name, normalized unique email, bcrypt password hash, timestamps. The password field is excluded from queries by default and omitted from API responses.
- **Project** — title, description, owner reference, member user references, timestamps, and an optional internal demo seed key. One user can own multiple projects; a project has one owner and can include multiple members.
- **Task** — title, description, status, priority, optional due date, required project reference, optional user assignee, timestamps, and an optional internal demo seed key. A project can contain multiple tasks; each task belongs to one project. An assignee must be the project owner or a project member.

The database uses references rather than embedded task documents. Deleting a project also deletes its tasks. Removing a project member clears that member's task assignments.

## API reference

All API paths are prefixed by `/api`. Project and task endpoints require `Authorization: Bearer <token>` and JSON bodies where applicable.

| Method | Endpoint | Access and behavior |
| --- | --- | --- |
| `GET` | `/api/health` | Public health response |
| `POST` | `/api/auth/register` | Public; create account and return token |
| `POST` | `/api/auth/login` | Public; authenticate and return token |
| `GET` | `/api/auth/me` | Authenticated current-user profile |
| `GET`, `POST` | `/api/projects` | List accessible projects with progress; create an owned project |
| `GET`, `PUT`, `DELETE` | `/api/projects/:id` | Owner/member read; owner-only edit/delete; delete also removes project tasks |
| `GET` | `/api/projects/:id/members` | Owner/member reads owner and member list |
| `POST` | `/api/projects/:id/members` | Owner invites existing user by email |
| `DELETE` | `/api/projects/:id/members/:memberId` | Owner removes member and clears their assignments |
| `GET`, `POST` | `/api/projects/:projectId/tasks` | Accessible project task list and task creation |
| `GET`, `POST` | `/api/tasks/project/:projectId` | Alternate project-scoped task list/create routes |
| `GET` | `/api/tasks` | Accessible task list; optional `search`, `projectId`, `status`, `priority` query parameters |
| `PUT`, `DELETE` | `/api/tasks/:id` | Update/delete task after parent-project access check; owners control assignment changes |

Task status values are `Todo`, `In Progress`, `Review`, and `Done`; priority values are `Low`, `Medium`, and `High`. Unauthorized/missing resources are generally returned as `404` to avoid disclosing another user's data; owner-only operations return `403`, invalid input `400`, missing authentication `401`, and duplicate membership `409`. Errors are JSON responses from centralized Express middleware.

## Local setup

### Prerequisites

- Node.js 20 or newer and npm
- A reachable MongoDB instance (local or hosted)

### Install and configure

From the repository root:

```sh
cp .env.example .env
npm install
npm install --prefix server
npm install --prefix client
```

Edit `.env` locally. Set `MONGODB_URI` to your MongoDB database and `JWT_SECRET` to a long random secret. SMTP values are optional; leave them blank to disable email. Never commit `.env`.

### Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `MONGODB_URI` | Yes | MongoDB connection string |
| `JWT_SECRET` | Yes | JWT signing secret; keep server-side |
| `PORT` | No | API port; defaults to `5000` |
| `JWT_EXPIRES_IN` | No | Token lifetime; defaults to `7d` |
| `CLIENT_ORIGIN` | No | Allowed frontend origin; defaults to `http://localhost:5173` |
| `APP_URL` | No | Frontend URL included in notification links; falls back to `CLIENT_ORIGIN` |
| `SMTP_HOST` | No | SMTP host; without it, email is disabled |
| `SMTP_PORT` | No | SMTP port; defaults to `587` |
| `SMTP_SECURE` | No | Set `true` for implicit TLS |
| `SMTP_USER`, `SMTP_PASSWORD` | No | SMTP credentials, configured only on the backend |
| `EMAIL_FROM` | No | Sender address required to send notifications |
| `VITE_API_URL` | No | Frontend API base URL; defaults to `http://localhost:5000/api` |

The server loads the root `.env` file by path. The Vite client and API use the local defaults above.

## Commands

Start both services from the repository root:

```sh
npm run dev
```

This runs the frontend at `http://localhost:5173` and API at `http://localhost:5000`. Alternatively, start them in separate terminals:

```sh
npm run dev --prefix server
npm run dev --prefix client
```

Build, test, and seed commands:

```sh
npm test --prefix server
npm run test:integration --prefix server
npm run build --prefix client
npm run seed --prefix server -- --email registered.user@example.com
npm run seed:two-user --prefix server -- --second-email second.user@example.com
```

The single-user seed adds ten seeded projects with six tasks each. The two-user seed adds three personal projects per account and four shared projects, with six tasks per project. It finds the primary account from the existing single-user demo seed unless `--primary-email` is supplied. Both scripts require registered accounts and are idempotent. The two-user cleanup command removes only its own seeded tasks and empty seeded projects:

```sh
npm run seed:two-user --prefix server -- --second-email second.user@example.com --cleanup
```

## Testing and build

`npm test --prefix server` runs tests that do not require a database. `npm run test:integration --prefix server` exercises API/database workflows against a uniquely named temporary database on the configured MongoDB server, then drops that test database. Run integration tests only when the configured MongoDB is reachable and suitable for temporary test databases.

`npm run build --prefix client` creates the production frontend bundle in `client/dist`. Current recorded verification: **9 backend unit/domain tests passed; the frontend production build passed.** The MongoDB integration suite could not complete in the last recorded run because `127.0.0.1:27017` timed out. No load-test stages or performance results are claimed.

## Screenshots and demo

No verified screenshot or public demo URL is currently included. Capture and add screenshots after starting the app with safe demo data:

1. `docs/screenshots/dashboard.png` — dashboard with populated statistics and recent work.
2. `docs/screenshots/projects.png` — project list and progress cards.
3. `docs/screenshots/project-detail.png` — task list, progress, and member panel.
4. `docs/screenshots/task-filters.png` — search and status/priority filters.
5. `docs/screenshots/mobile.png` — responsive mobile navigation and content.

Use demo/test accounts, and ensure screenshots do not show real email addresses, secrets, or private project information. Add a demo URL only after deployment and verification.

## Deployment

The project has not been deployed. For a deployment:

1. Provision MongoDB and a database user limited to the application database.
2. Deploy the Express server to a Node.js host. Configure `MONGODB_URI`, `JWT_SECRET`, `PORT`, `CLIENT_ORIGIN`, and `APP_URL` in that host's secret manager. Configure SMTP only if a mail account is available and verified.
3. Build the client with `VITE_API_URL` set to the deployed API base URL ending in `/api`, then serve `client/dist` from a static host.
4. Use HTTPS, set the exact deployed frontend origin in `CLIENT_ORIGIN`, and verify `/api/health`, authentication, and the core project/task flows.
5. Run integration tests against a dedicated test database before release. Do not point test or load-test processes at production data.

## Known limitations and future work

- MongoDB must be available for integration tests and seed scripts; the last integration attempt was blocked by the local MongoDB connection timeout.
- Email is optional and depends on operator-provided SMTP credentials. Delivery is only reported as successful after the SMTP send call succeeds.
- Membership invitations support existing registered users only; there is no pending invitation or acceptance flow.
- There is no role system beyond project owner/member, and no task comments, attachments, recurring tasks, or audit history.
- The k6 scenario and runner exist, but a dedicated database, two configured accounts, and staged run results are still prerequisites. The 1000-VU target has not been verified.
- Main React page components are currently grouped in `App.jsx`; they could be split as the feature set grows.

## Code0 AI development experience

I used Code0 during planning and workspace investigation for the DevTrack assessment. The activities I can substantiate from my development history are:

| Activity | Prompt evidence | Outcome and attribution |
| --- | --- | --- |
| Initial project planning | I asked Code0 for initial project planning for the DevTrack internship assessment; the exact prompt text is not preserved in the available history. | Planning support only. The source implementation is not attributed to Code0. |
| Architecture exploration | I used Code0 to explore the application architecture; exact prompt text and a specific architecture finding are not preserved. | Exploration only; this README describes the architecture verified from the current source. |
| Development plan review | I used Code0 to review and optimize the development plan; exact prompt text is not preserved. | Plan review only; no implementation outcome is attributed to Code0. |
| Workspace/repository investigation | I used Code0 to investigate the workspace and repository; exact prompt text and findings are not preserved. | Investigation only; file structure and current implementation claims above were checked against the source in this workspace. |

Code0 did **not** implement source code, based on my account of its use. The implementation and verification reflected here were performed separately in the development workspace with coding tools. No exact Code0 prompt quotes, undocumented findings, or Code0 coding outcomes are claimed.

## GitHub submission checklist

- `.env` and `load-testing/.env` are ignored; `.env.example` contains placeholders only.
- `node_modules/`, `dist/`, coverage, and local load-test reports are ignored.
- Review `git status` and inspect staged changes before committing. Never stage environment files, credentials, database dumps, or private demo data.
- Add the screenshots listed above if suitable captures become available.
