> Current release: **v5.24.0 — Production RBAC + Attendance + Payroll**

# Xynysys Control

Xynysys Corporation's private internal operating system for project delivery, people, teams, performance and governance.

## Product areas

- End-to-end Time & Attendance with clock in/out, coded shift events, corrections, team review and CSV export
- PTO/time-off requests with approval workflow, calendar synchronization and balance enforcement
- Hourly payroll with private employee pay profiles, configurable percentage deductions, scheduled draft generation, payout-date workflow and employee payslips
- Server-enforced RBAC for Admin, Project Manager, Lead, Member, Intern and Auditor
- Role-specific home workspaces for Admin, Project Manager, Lead, Member and Auditor
- Project portfolio and visual SDLC phase governance
- Employee profiles with Cloudinary profile photos
- People directory and access roles
- Organization tree and reporting manager relationships
- Team creation and membership
- Work assignment to individual employees
- Personal **My Work** workspace
- KPI assignment and employee performance profiles
- Personal KPI visibility for employees
- Risks, decisions, artifacts, sign-offs and audit activity
- Cloudinary-backed project artifacts
- MongoDB-backed structured company data
- Secure cookie authentication and startup admin synchronization

## Production architecture

This repository intentionally uses one simple Node project so it can run as one Render Web Service.

```text
src/                React + Vite UI
server/             Express API
server/models/      MongoDB/Mongoose data model
server/routes/      API routes
public/             Official Xynysys brand assets
render.yaml         Render blueprint
```

The production Express server serves both `/api/*` and the Vite `dist` output.

## Local development

1. Copy `.env.example` to `.env`.
2. Configure MongoDB Atlas, JWT, Cloudinary and the administrator variables.
3. Run:

```bash
npm install
npm run dev
```

Open `http://localhost:5000`.

## Render deployment

Build command:

```bash
npm install && npm run build
```

Start command:

```bash
npm start
```

Required environment variables:

- `MONGODB_URI`
- `JWT_SECRET`
- `ADMIN_NAME`
- `ADMIN_EMAIL`
- `ADMIN_PASSWORD`
- `CLOUDINARY_CLOUD_NAME`
- `CLOUDINARY_API_KEY`
- `CLOUDINARY_API_SECRET`
- `CLIENT_ORIGIN` — set to the deployed Render HTTPS URL

`ADMIN_*` is synchronized on server startup, so the configured administrator does not depend on running a seed script.


### MongoDB environment
Xynysys Control uses exactly **one MongoDB environment variable**:

`MONGODB_URI`

Use the standard `mongodb://` Atlas multi-host form and include `/xynysys_control` in the URI itself. The application does not use SRV lookup, `MONGODB_DB_NAME`, or alternate Mongo URI variables.

## Persistence

MongoDB is the system of record for structured business information such as employees, teams, reporting lines, projects, assignments, KPIs, risks, decisions and approvals.

Cloudinary persists binary/media assets such as employee profile photos and project artifacts. This split keeps the data model queryable while giving uploaded files reliable object/media storage.

## Security before company rollout

- Use a dedicated production Atlas database user.
- Allow only required Atlas network access.
- Use a long random `JWT_SECRET`.
- Use a unique strong `ADMIN_PASSWORD`.
- Keep `.env` out of Git.
- Set the production `CLIENT_ORIGIN`.
- Restrict Cloudinary credentials to server environment variables only.
- Review employee roles after the first administrator signs in.


## Final readability pass
This release preserves the existing page/section heading scale while increasing
body content, cards, tables, labels, controls, employee/project details, KPI
descriptions, and modal content for easier day-to-day use.


## Governed organization model
- `ADMIN_*` environment variables are **bootstrap-only**.
- They create/promote the first Admin only when the database contains no Admin.
- Once an Admin exists, later restarts do not overwrite that Admin's password/name/role from `.env`.
- Admins can create additional Admins, Project Managers, Leads, Members and Auditors.
- Only Admins can create teams.
- Every team is assigned to one Project Manager.
- Project Managers cannot create another Project Manager or another team.
- Project Managers can create Members only, automatically inside their own team and reporting to them.
- Members, Leads and Auditors cannot create accounts or teams.
- Every employee gets an immutable-style `XYN-0001` employee ID automatically.
- Existing employees missing an ID are backfilled at startup.
- The Organization page contains the master company tree.
- Selecting/clicking a Project Manager or team opens that team's dedicated tree.
- Profile pictures are displayed in master and team trees.


## Legacy employee-location migration
Older builds may contain `users.location` as GeoJSON objects. This release
normalizes those records through the native MongoDB driver during startup,
before Mongoose hydrates User documents. Employee location is now a normal
human-readable string.


## Role authorization matrix
The application now enforces controls both in the UI and API.

- **Admin:** full company controls; create admins/managers/other roles; create teams; master org tree; full performance/audit access.
- **Project Manager:** manage projects and own team; add Members only; assign work/KPIs to own team; cannot create teams or managers.
- **Lead:** team/project execution and performance visibility; no user/team creation.
- **Member:** own work, own KPIs/profile, team hierarchy visibility; no management controls.
- **Auditor:** broad read-only governance/audit visibility; no mutation controls.

The Organization screen is rendered as a true top-down reporting tree with branch connectors. Managers can drill into their own team tree, and profile photos appear in hierarchy nodes.


## Collaboration release
- The app uses the `xynysys_control` database encoded directly inside the single `MONGODB_URI`.
- Users from unrelated apps/databases are no longer returned by Xynysys Control.
- Internal messaging includes organization, team and private group conversations.
- Employees can create private groups from people visible to them.
- Calendar supports tasks, deadlines, meetings, milestones, reminders and important dates.
- Calendar visibility supports private, team and organization scopes according to role.
- Notification center persists message/task/deadline notifications in MongoDB.
- Body and supporting typography is enlarged across the product for everyday readability.


## Control 3.0 collaboration & governance
- Socket.IO realtime direct/team/group/organization messaging with typing + presence.
- Clicking a visible employee opens/creates the direct thread immediately.
- Chat supports Cloudinary-backed attachments (25 MB/file server limit).
- Admin-only offboarding deactivates access without deleting project/KPI/message/audit history.
- Last active Admin and self-deactivation are protected.
- Role controls are enforced in both API and UI; Project Managers/Leads are scoped to their team for assignment/performance.
- Members can update their own assigned task status but cannot create arbitrary work, risks, decisions, teams or employees.


## Collaboration & people operations
- Microsoft Teams-style people/chat navigator: click a visible employee to open the direct thread.
- Socket.IO realtime messages, presence, typing indicators and realtime notification refresh.
- Organization, team, direct and custom-group conversations.
- Cloudinary-backed chat attachments.
- Admin-only resignation/termination offboarding and reactivation; historical records are retained.
- Project shared directory with virtual folders and drag/drop multi-file upload.
- UI + API role controls are aligned; see `ROLE_MATRIX.md`.


## v3.1 manager scope and collaboration fixes
- Project Managers see only projects they own, including dashboard/project-detail/shared-drive API access.
- Project Managers can create, read, update, deactivate/reactivate (soft-delete) Lead/Member records in their own team.
- Common employee and project-control fields use select pickers instead of free-text where a controlled vocabulary exists.
- Direct chats now authorize correctly after Mongoose population.
- Chat images render inline and Cloudinary upload failures return actionable errors.
- Calendar switches to a mobile agenda layout below 720px.

- Multipart uploads now let the browser set boundaries automatically; chat image previews render inline.


## v3.2 Work collaboration
- Every project work item can be opened in a dedicated detail drawer.
- Work detail shows description, status, priority, due date, estimate/actual and assignees.
- Project leaders can assign multiple employees to the same work item.
- Legacy single-assignee tasks are automatically backfilled into the new `assignees[]` model.
- Members assigned to a work item can update their own execution status/actual effort.
- Responsive layout hardened for widescreen, laptop, tablet, mobile and narrow phones.


## v3.3 Chat
- sent and received messages use distinct chat bubbles
- image attachments render inline
- group/team/organization chats support a custom chat photo when the user's role permits it
- direct messages continue to use the other employee's profile photo
- direct/group chats can be removed from your own chat list
- group owners/Admins can delete a group for everyone
- organization/team channels are protected from deletion
- Cloudinary supports either `CLOUDINARY_URL` or split `CLOUDINARY_*` variables
- `/api/messages/cloud/status` verifies server-side Cloudinary authentication


## v3.4
- Chat photo/file uploads now use the same minimal Cloudinary `uploadBuffer` path as working profile/project uploads.
- Message actions and composer controls are fully styled.
- Project Activity is a GitHub-style contribution timeline.
- Projects can store a GitHub repository URL; connecting/removing it writes project activity.
- Engineering/technology employees can add their GitHub profile URL.
- Internal Careers supports open roles, employee applications, Admin review states, notifications and exact HTML job formatting.
- Admin job editor includes headings, bold/italic/underline, lists, quotes, code blocks, alignment, links, text sizing, color, undo/redo and live preview.


## v3.4.1 chat/cloud upload fix
Chat attachments and chat photos now use the same Cloudinary `uploader.upload(data-uri)`
flow as the working project Shared Drive route. This intentionally removes the separate
stream-upload path from chat so Render uses one proven Cloudinary upload mechanism
throughout file collaboration.


## v3.4.2 fixes
- Fixed `StrictPopulateError: assignees` by adding `Task.assignees[]` to the actual Mongoose schema.
- Existing single-assignee tasks are migrated automatically at startup.
- Task creation/update now validates and persists multiple assignees.
- Fixed project GitHub repository persistence and URL normalization.
- Removed accidental phase-level GitHub field from the Project schema.
- Rebuilt login placement with explicit desktop columns and tablet/mobile breakpoints.


## v3.5 Connected system

- Chat attachments now use the exact `uploadBuffer()` path used by the working employee profile photo flow.
- Messages are realtime through the existing Socket.IO context instead of relying on polling.
- Employees can edit their own messages and delete their own messages; Admin can moderate-delete.
- Message bubbles show local timestamps, edited state, click actions and employee profile navigation.
- My Work and Project Work cards open a dedicated connected work screen.
- Work detail links back to its project and out to assigned employee profiles.
- Employee profiles link to messaging, performance and recent work.
- Project activity actor names link to employee profiles.
- Internal career applicants link to their employee profile.
- Multi-assignee tasks are respected by My Work queries.


## v3.6 streamlined operating model
- Project Managers can create Team Leads and Team Members inside their own team.
- Members may report directly to the PM or to an existing Team Lead.
- Every project shows its connected people immediately.
- Admin/PM can add/remove project members with server-side scope enforcement.
- Messages People updates in realtime when a person is created and refreshes on opening People.
- Small screens use a hamburger navigation drawer.
- Dashboard adds restrained semantic colors and dimensional 3D interaction.


## v3.7 governed lifecycle
- Direct-message People directory now returns all active organization employees and uses both `people` and `users` response keys.
- Project Settings page provides manual GitHub URL, deployment URL, project details, profile image and cover image.
- Only the owning Project Manager can edit project settings, membership and SDLC timeline.
- Work assignees are read-only for task details. They use completion evidence, compliance, coaching and post-review workflows instead.
- Team Leads can edit only work they created; work assigned by the Project Manager is protected from Lead edits.
- Administrators/Auditors cannot be selected as work assignees.
- Project members can submit mandatory project completion contribution notes.
- Chat images open in an in-app lightbox.
- Employees can change their password from Profile.
- Phone/tablet responsive rules were expanded across project, messages, work, careers, calendar, modals and dashboard.


## v3.8 systematic governance
- Admin is master across projects, work, timeline, settings and shared files.
- Admin can assign work to Project Managers, Leads and Members.
- Admin-assigned work is immutable to a Manager assignee; only Admin can alter its definition.
- Each assignee has an independent submission record with manager/admin review actions.
- Review dropdown supports Approve, Decline (reason required), Request Coaching and Coaching Note.
- My Work contains only work explicitly assigned to the signed-in employee, separated into Current and Work History.
- Managers can open team employee profiles and view up to 100 work-history records.
- Shared Drive permissions: Admin and owning Project Manager manage all items; everyone else can modify/delete only items they created.
- Project Settings now works for Admin and owning Project Manager and uses validated dates/URLs.
- Work Detail is a compact tabbed workspace instead of one long page.
- Stable scrollbar/button geometry prevents common modal/button layout shifts.
- Phone layout is rebuilt around a 60px app bar, bottom-sheet modals, single-column work/project surfaces and touch-visible file actions.


## v3.8.1 team hierarchy
- Project Manager → Team → exactly one Team Lead → Members/Interns.
- Project Managers can create and govern multiple teams.
- Team Lead uniqueness is enforced by schema and API.
- Members/Interns require a Team Lead and report to that Lead.
- Project Managers can assign work to Leads, Members and Interns across teams they manage.
- Team Leads can assign work to Members and Interns in their own team.
- Intern is a first-class assignable employee role with non-management permissions.
- Legacy teams are normalized on startup.


## v3.8.3 system correction
- Fixed My Work Hooks crash permanently by removing `useMemo` from the component; no React hook exists after a conditional return.
- Removed the project-level “what each person delivered” / completion log. Delivery evidence stays inside each Work item and per-assignee submission.
- My Work remains strictly personal: only tasks assigned to the signed-in employee.
- Project Managers/Admin see all Work in projects they can access.
- Members/Interns see only their own project Work; Team Leads see work they created plus work assigned to themselves.
- Employee Work History is private to that employee, Admin, and the Project Manager who manages the employee’s team.
- Connected Team Leads can update project SDLC stages; Admin and owning Project Manager retain authority too.
- Project Settings control now uses explicit router navigation and the Settings screen has hardened loading/error behavior.


## v3.8.4 workflow reliability
- Assignees cannot perform compliance decisions or give coaching; their Work definition is read-only.
- Assignees can submit work versions, attach evidence files, and request coaching.
- Every submission is preserved as an immutable version with timestamp, files and independent review status.
- Reviewer authority (Admin/assigning Manager/Lead according to source authority) controls compliance, approvals, declines and coaching notes.
- Project Settings now works for Project Managers based on project access rather than legacy owner-only matching.
- Project member filtering uses all teams managed by a Project Manager.
- Mobile hamburger navigation has explicit high-z-index, fixed geometry and guaranteed visibility on tablet/phone widths.
- Critical routes/buttons for settings, submissions, reviews and coaching were cross-checked frontend ↔ backend.


## v3.9.2 startup migration fix
- Fixed production startup crash where Mongoose `sanitizeFilter` caused the employee-ID `$exists` migration predicate to be cast as a string value.
- Employee ID backfill now uses MongoDB's native collection API for migration-only operator queries.
- `sanitizeFilter` remains enabled globally for normal application queries.
- Existing employee IDs are preserved; only missing/null/empty IDs are backfilled.


## v3.9.3 Mongo query-operator fix
- Fixed startup failure where Mongoose global `sanitizeFilter` rewrote trusted `$in` filters on the `role` string field.
- Removed global `sanitizeFilter` because this server constructs Mongo filters internally from validated IDs/enums and does not pass raw request objects into Mongoose filters.
- Preserved `strictQuery` and the existing API validation/authorization layers.
- Team hierarchy startup normalization now uses the native MongoDB collection API for `$in` / `$ne` migration predicates.
- Employee-ID backfill continues to use the native collection API.
- Audited server code for direct `find(req.body)`, `find(req.query)`, and similar raw request-filter usage; none is present.


## v3.9.4 development CSP / Vite fix
- Fixed `@vitejs/plugin-react can't detect preamble` when running the Express + Vite development server.
- Helmet now uses a Vite-compatible development CSP only when the app is not in production.
- Development permits inline/eval JavaScript because React Refresh/HMR requires it.
- Production retains the strict `script-src 'self'` policy with no `unsafe-inline` or `unsafe-eval`.
- `index.html` contains no application inline JavaScript.
- No Bugsnag dependency or source reference exists in the application; `sessions.bugsnag.com ... ERR_BLOCKED_BY_CLIENT` originates outside this app (typically a browser extension/devtool integration).


## v3.9.5 automatic Xynysys email identities
Employee creation no longer accepts a manually entered work email. The server generates the identity from the first initial and last name under `@xynysys.com`. For example, `Saman Singh` receives `s.singh@xynysys.com`; the next employee with the same generated base receives `s.singh1@xynysys.com`, then `s.singh2@xynysys.com`. Existing addresses are never renamed. The database unique email index remains the concurrency guard.

### Email collision rule
Uniqueness is based on the generated email base, not the employee's exact full name. For example, Saman Singh, Simran Singh, Sahil Singh, and Sara Singh all map to the `s.singh` namespace. They receive `s.singh@xynysys.com`, `s.singh1@xynysys.com`, `s.singh2@xynysys.com`, and so on according to the first available address.

## v3.10.2 Render production asset hardening
Production bundles now use stable asset names (`/assets/app.js`, `/assets/app.css`, and stable named chunks) and are always revalidated. This prevents a cached HTML document from requesting Vite hashes removed by a newer Render deployment. Missing `/assets/*` resources return a clean 404 and can never fall through to the SPA or API JSON error handler. `/api/health/build` reports the JS/CSS files present in the running deployment for deployment diagnostics.

- v5.12: notification panel scrollbar polished and notification typography reduced.

## v5.20 Integrated Operations
- Approvals Center aggregates pending work submissions and routes review back into the existing Work Detail authority flow.
- Activity ledger exposes the existing audit trail across authorized projects.
- Project Health derives a portfolio signal from existing project progress, status, overdue work and blocked work.
- Goals & OKRs reuses the existing KPI/performance records; KPI schema now supports objective, scope, parent goal and due date.
- Knowledge Base adds permission-aware internal articles and writes changes into the existing audit system.
- Ctrl/Cmd+K now searches authorized projects, people, work and published knowledge records.

## v5.20.4 — Governed Knowledge + Table Alignment

- Added full Knowledge article CRUD with server-enforced RBAC.
- Added Markdown (`.md`) import with optional frontmatter metadata.
- Added Markdown-aware article rendering.
- Fixed primary-cell alignment across Projects, People, Careers, My Work, and Knowledge tables.
- Added Knowledge as a CMS-style data-management table with search/category/status filters.
- Widened the executive Overview stage on large desktops without making it edge-to-edge.
- Added stricter project/category scoping for Knowledge drafts, publishing, editing, deletion, and global search.
