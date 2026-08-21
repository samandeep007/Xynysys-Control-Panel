# Xynysys Control — Deployment Guide (v5.31.2)

## Recommended production topology
Run the React/Vite frontend and Express/Socket.IO API from the same Render Web Service. In production, Express serves the compiled `dist/` frontend, so no separate static-site deployment is required. MongoDB Atlas stores application data and Cloudinary stores uploaded media.

## 1. Prerequisites
- Node.js 22.x (the project accepts Node >=22 and <25)
- npm 10+
- MongoDB Atlas database
- Cloudinary account for uploads
- GitHub repository containing this project

## 2. Local verification before deployment
From the folder containing `package.json`:

```bash
npm install
npm run release:check
npm run build
npm run dev
```

Open `http://localhost:5000`. Confirm sign-in, Clock & Timesheets, payroll, messages/uploads, and `/api/health/ready`.

## 3. Environment variables
Configure these in Render > Service > Environment. Never commit real secrets to Git.

Required:
- `NODE_ENV=production`
- `MONGODB_URI` — Atlas multi-host `mongodb://` connection string ending in `/xynysys_control?...`
- `JWT_SECRET` — random secret of at least 32 characters
- `PAYROLL_DATA_ENCRYPTION_KEY` — a different random secret of at least 32 characters; required to decrypt SIN and banking details
- `CLOUDINARY_URL=cloudinary://API_KEY:API_SECRET@CLOUD_NAME`

Bootstrap values (required only until the first Admin is created):
- `ADMIN_NAME`
- `ADMIN_EMAIL`
- `ADMIN_PASSWORD`

Optional:
- `CLIENT_ORIGIN` — leave empty when the frontend is served by the same Render service. If a separate browser origin is used, provide the exact HTTPS origin.
- `LOG_LEVEL=info`

## 4. MongoDB Atlas
1. Create a dedicated database user for Xynysys Control.
2. Use a strong generated password and give it only the database privileges the app requires.
3. Configure Atlas Network Access so the Render service can reach the cluster. If your Render plan does not provide a fixed outbound IP, Atlas may require a broader network rule; use the narrowest rule your hosting setup permits.
4. Copy the standard multi-host connection string into `MONGODB_URI`. Keep `xynysys_control` as the database name.

## 5. Deploy on Render
The repository includes `render.yaml`. You can create a Blueprint from the repository, or configure a Web Service manually.

Manual values:
- Runtime: **Node**
- Branch: your production branch, normally `main`
- Build command: `npm install && npm run release:check && npm run build`
- Start command: `npm start`
- Health check path: `/api/health/ready`

Do not set a hard-coded `PORT`; Render supplies it automatically and the server reads the platform value.

## 6. First production launch
After deployment:
1. Open `https://YOUR-SERVICE.onrender.com/api/health/ready` and confirm HTTP 200 with `ok: true`.
2. Open `/api/health/build` and confirm production mode plus compiled JS/CSS assets.
3. Sign in with the bootstrap Admin credentials.
4. Immediately change the bootstrap password from the application.
5. Once the Admin account exists, removing `ADMIN_PASSWORD` from Render is recommended; the bootstrap process does not overwrite an existing Admin.

## 7. Custom domain
In Render > Settings > Custom Domains, add the intended hostname (for example `control.xynysys.com`). Render will display the DNS record to create at your DNS provider. Remove conflicting A/CNAME records, wait for DNS verification, then verify HTTPS. When Express serves both frontend and API from that same domain, leave `CLIENT_ORIGIN` blank.

## 8. Updating production
For each release:

```bash
git add .
git commit -m "Release v5.31.2"
git push origin main
```

With Render Auto-Deploy enabled, the push starts a new build. Before promoting significant payroll/attendance changes, run `npm run release:check` and `npm run build` locally.

## 9. Production smoke test
After every deployment verify:
- `/api/health/ready` returns 200
- Sign in/sign out
- Dashboard Clock In / Timesheet / Time Off buttons
- Clock in, activity transition, and clock out
- Closed shift appears in My Timesheet immediately
- Admin Team Status and Team Timesheets
- Attendance adjustment + audit reason
- Payroll draft/reconciliation/finalization
- Employee-specific payroll history and payslip download
- Messages/Socket.IO realtime updates
- Cloudinary upload
- Browser refresh on nested routes such as `/attendance` and `/payroll`

## 10. Rollback
If a deployment fails, use Render's previous successful deploy rollback/redeploy capability or revert the Git commit and push. Never solve a production regression by editing finalized payroll or attendance records directly in MongoDB; use the application's correction/audit workflows.


## v5.33+ sensitive payroll data

Set an additional production environment variable before deploying:

```text
PAYROLL_DATA_ENCRYPTION_KEY=<a unique random secret of at least 32 characters>
```

This key encrypts employee SIN, home-address and direct-deposit data with AES-256-GCM before it is stored in MongoDB. Use a secret that is different from `JWT_SECRET`. Back it up in your secure secret manager. **Do not rotate or delete this key without a migration**, because existing payroll profiles cannot be decrypted with a different key. Never commit the real value to Git.
