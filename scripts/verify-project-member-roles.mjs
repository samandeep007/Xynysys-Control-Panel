import fs from'node:fs';
const model=fs.readFileSync(new URL('../server/models/Project.js',import.meta.url),'utf8');
const routes=fs.readFileSync(new URL('../server/routes/projects.js',import.meta.url),'utf8');
const ui=fs.readFileSync(new URL('../src/pages/ProjectDetail.jsx',import.meta.url),'utf8');
const checks=[
['project role schema',model.includes('projectMembers')&&model.includes("'Team Lead','Member','Intern'")],
['single lead backend guard',routes.includes("if(leads.length>1)")],
['role assignments endpoint',routes.includes('req.body.assignments')],
['team import',routes.includes("import Team from'../server/models/Team.js'")],
['project role population',routes.includes("populate('projectMembers.user'")],
['role picker UI',ui.includes('Project role')&&ui.includes('setProjectRole')],
['single lead UI guard',ui.includes('selectedLead')]
];
let bad=false;for(const [n,ok]of checks){console.log(`[project-role] ${ok?'PASS':'FAIL'} ${n}`);if(!ok)bad=true}process.exit(bad?1:0);
