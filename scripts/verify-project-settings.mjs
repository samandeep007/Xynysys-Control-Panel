import fs from'node:fs';
const app=fs.readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
const detail=fs.readFileSync(new URL('../src/pages/ProjectDetail.jsx',import.meta.url),'utf8');
const settings=fs.readFileSync(new URL('../src/pages/ProjectSettings.jsx',import.meta.url),'utf8');
const routes=fs.readFileSync(new URL('../server/routes/projects.js',import.meta.url),'utf8');
const checks=[
 ['route mounted',app.includes('path="/projects/:id/settings" element={<ProjectSettings/>}')],
 ['detail uses router Link',detail.includes('to={`/projects/${id}/settings`}')],
 ['settings fetches project',settings.includes('api.get(`/projects/${id}`)')],
 ['settings saves',settings.includes('api.patch(`/projects/${id}/settings`,form)')],
 ['backend settings route',routes.includes("r.patch('/:id/settings',allow('Admin','Project Manager')")],
 ['owning PM enforced',routes.includes("req.user.role==='Project Manager'&&String(access.project.owner)!==String(req.user._id)")]
];
let failed=false;
for(const [name,ok] of checks){console.log(`[settings] ${ok?'PASS':'FAIL'} ${name}`);if(!ok)failed=true}
process.exit(failed?1:0);
