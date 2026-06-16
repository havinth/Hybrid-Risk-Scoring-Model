# Hybrid Risk Scoring Framework Web App

Full stack reference implementation for the FYP:

Hybrid Risk Scoring Framework for Software Dependency Vulnerabilities in Supply Chain Systems.

Stack:
- Frontend: React (Vite) + Tailwind CSS
- Backend: Node.js (Express) + Prisma ORM
- Database: PostgreSQL
- Auth: JWT + bcrypt
- Visuals: Recharts (charts) + react-force-graph-2d (dependency graph)

## Quick start (Docker)

1. Copy env template and edit if you want:
   - `cp backend/.env.example backend/.env`

2. Start everything:
   - `docker compose up --build`

3. Apply DB migrations and seed demo data (first run):
   - `docker compose exec backend npm run prisma:migrate`
   - `docker compose exec backend npm run prisma:seed`

4. Open:
   - Frontend: http://localhost:5173
   - Backend health: http://localhost:8080/health

Background scanning watches `backend/scan-inbox` for JSON files. By default `AUTO_SCAN_PROJECT_ID=latest`, so new scans are imported into the newest project you created. Set `AUTO_SCAN_PROJECT_ID` to a numeric project ID only if you want to lock scanning to one project.

The scanner accepts:
- `package.json` style files with `dependencies`, `devDependencies`, `optionalDependencies`, or `peerDependencies`; these are checked against OSV before vulnerable dependencies are imported.
- Dashboard/API style files with a top-level `dependencies` array; these rows are imported directly and scored.
- Raw OSV vulnerability JSON; affected packages are extracted using the same normalisation as the dashboard importer.

Example dashboard/API style background file:
```json
{
  "dependencies": [
    {
      "name": "lodash",
      "version": "4.17.21",
      "ecosystem": "npm",
      "depth": 1,
      "centrality": 0.55,
      "release_recency_days": 120,
      "cvss_score": 7.5,
      "exploit_probability": 0.21,
      "exposure_days": 60
    }
  ]
}
```

Demo accounts created by seed:
- Admin: `admin@demo.local` / `Admin123!`
- Analyst: `analyst@demo.local` / `Analyst123!`

## Local dev (no Docker)

### Database
Run PostgreSQL locally and set `DATABASE_URL` in `backend/.env`.

### Backend
```bash
cd backend
npm install
npm run prisma:generate
npm run prisma:migrate
npm run prisma:seed
npm run dev
```

### Frontend
```bash
cd frontend
npm install
npm run dev
```

## API examples

Login:
```bash
curl -s -X POST http://localhost:8080/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@demo.local","password":"Admin123!"}'
```

Import dependencies (JSON list):
```bash
curl -s -X POST http://localhost:8080/api/projects/1/dependencies/import \
  -H "Authorization: Bearer <JWT>" \
  -H "Content-Type: application/json" \
  -d '{
    "dependencies":[
      {"name":"lodash","version":"4.17.21","ecosystem":"npm","depth":1,"centrality":0.55,"release_recency_days":120,"cvss_score":7.5,"exploit_probability":0.21,"exposure_days":60}
    ]
  }'
```

Save org profile:
```bash
curl -s -X POST http://localhost:8080/api/projects/1/org-profile \
  -H "Authorization: Bearer <JWT>" \
  -H "Content-Type: application/json" \
  -d '{"patch_latency_days":30,"governance_maturity":3,"sbom_coverage_percent":75}'
```

Calculate and store hybrid scores:
```bash
curl -s -X POST http://localhost:8080/api/projects/1/score \
  -H "Authorization: Bearer <JWT>" \
  -H "Content-Type: application/json" \
  -d '{"weights":{"wT":0.4,"wD":0.35,"wO":0.25}}'
```

Notes:
- You can omit `weights` to use the latest stored weight config (defaults are seeded).
- Risk levels are derived from final score:
  - High: >= 70
  - Medium: 40 to 69.99
  - Low: < 40
