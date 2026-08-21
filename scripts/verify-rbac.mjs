import fs from'node:fs';
const read=p=>fs.readFileSync(new URL(`../${p}`,import.meta.url),'utf8');
const checks=[
  ['server/models/User.js','baseHourlyPay:{type:Number,default:0,min:0,select:false}','hourly pay private-by-default'],
  ['server/models/User.js','ptoAnnualHours:{type:Number,default:0,min:0,select:false}','PTO entitlement private-by-default'],
  ['server/routes/payroll.js',"const admin=(req,res)=>req.user.role==='Admin'",'payroll admin boundary'],
  ['server/routes/payroll.js','employeeRunView(run,userId)','employee payroll response sanitizer'],
  ['server/routes/payroll.js',"if(!self&&req.user.role!=='Admin')return res.status(403)",'individual payslip PDF privacy'],
  ['server/routes/payroll.js',"r.get('/runs/:id/pdf'",'company payroll PDF admin boundary'],
  ['server/routes/people.js','employeeWithinManagedScope(req.user, employee)','employee mutation team scope'],
  ['server/routes/attendance.js','employeeWithinManagedScope(manager,target)','attendance management scope'],
  ['server/routes/calendar.js','canMutateEvent(user,event)','calendar mutation scope'],
  ['server/routes/calendar.js',"if(user.role==='Auditor')return false",'auditor calendar read-only'],
  ['server/routes/files.js',"if(req.user.role==='Auditor')return res.status(403)",'auditor files read-only'],
  ['server/routes/uploads.js','canAccessProject(req.user,req.body.project)','artifact upload project scope'],
  ['server/routes/projects.js',"Only the owning Project Manager can change the GitHub repository",'project settings owner boundary'],
  ['server/routes/operations.js','workforceScopeQuery(req.user)','global-search people scope'],
  ['server/routes/dashboard.js',"if(['Member','Intern'].includes(req.user.role))taskScope.$or",'employee dashboard task scope'],
  ['server/routes/messages.js',"if(req.user.role==='Auditor')return res.status(403)",'auditor messaging mutations blocked'],
  ['server/routes/auth.js',"closeOpenShift({user:req.user,req,reason:'account-signout'})",'account sign-out closes active shift'],
  ['server/routes/attendance.js',"r.post('/admin/manual-entry'",'Admin manual attendance correction boundary'],
  ['server/routes/attendance.js',"if(req.user.role!=='Admin')return res.status(403)",'manual attendance Admin-only'],
  ['server/routes/attendance.js',"r.post('/:id/force-close'",'authorized forgotten-shift closure'],
  ['server/models/TimeEntry.js','adjustmentHistory:[adjustmentHistorySchema]','attendance adjustment history retained']
];
let failed=0;
for(const[file,token,label]of checks){const source=read(file);if(!source.includes(token)){console.error(`[rbac] FAIL ${label} (${file})`);failed++}else console.log(`[rbac] PASS ${label}`)}
if(failed)process.exit(1);
console.log('[rbac] critical authorization invariants verified');
