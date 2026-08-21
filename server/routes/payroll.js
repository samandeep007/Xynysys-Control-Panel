import{Router}from'express';
import{auth}from'../middleware/auth.js';
import User from'../models/User.js';
import TimeEntry from'../models/TimeEntry.js';
import TimeOffRequest from'../models/TimeOffRequest.js';
import PayrollRun from'../models/PayrollRun.js';
import PayrollAdjustment from'../models/PayrollAdjustment.js';
import PayrollProfile from'../models/PayrollProfile.js';
import{audit}from'../utils/audit.js';
import{encryptPayrollPayload,decryptPayrollPayload}from'../utils/payrollCrypto.js';
import{normalizePayrollPatch,validatePayrollData,payrollStatus,payrollFieldLabels}from'../utils/payrollProfile.js';
import{createTextPdf,payrollSlipPages}from'../utils/simplePdf.js';
import{generatePayrollRun,getPayrollSettings,ptoHoursInPeriod,reconcilePayrollPeriod,lockPayrollInputs,roundMoney,dayStart,dayEnd}from'../services/payrollService.js';
const r=Router();r.use(auth);
const admin=(req,res)=>req.user.role==='Admin'||(res.status(403).json({message:'Payroll administration is restricted to Admin.'}),false);

function publicPayrollProfile(profile){
  const missing=profile?.missingFields||['legalName','sin','addressLine1','city','province','postalCode','taxProvince','paymentMethod','bankName','institutionNumber','transitNumber','accountNumber','accountType'];
  return {
    exists:Boolean(profile),
    completionStatus:profile?.completionStatus||'Missing',
    missingFields:missing,
    missingLabels:payrollFieldLabels(missing),
    missingCount:profile?missing.length:13,
    lastSubmittedAt:profile?.lastSubmittedAt||null
  };
}

r.get('/profile/me',async(req,res)=>{
  const profile=await PayrollProfile.findOne({user:req.user._id}).lean();
  res.json({profile:publicPayrollProfile(profile)});
});

r.put('/profile/me',async(req,res)=>{
  if(req.user.role==='Auditor')return res.status(403).json({message:'Auditor access is read-only.'});
  const existing=await PayrollProfile.findOne({user:req.user._id}).select('+encryptedPayload');
  let current={};
  if(existing?.encryptedPayload){
    try{current=decryptPayrollPayload(existing.encryptedPayload,req.user._id)}catch{return res.status(500).json({message:'Existing payroll profile could not be decrypted. Contact Admin.'})}
  }
  const patch=normalizePayrollPatch(req.body||{});
  const merged={...current,...patch};
  const errors=validatePayrollData(merged);
  if(errors.length)return res.status(400).json({message:errors[0],errors});
  const state=payrollStatus(merged);
  const now=new Date();
  const profile=existing||new PayrollProfile({user:req.user._id});
  profile.encryptedPayload=encryptPayrollPayload(merged,req.user._id);
  profile.completionStatus=state.completionStatus;
  profile.missingFields=state.missingFields;
  profile.lastSubmittedAt=now;
  profile.completedAt=state.completionStatus==='Complete'?(profile.completedAt||now):undefined;
  await profile.save();
  await audit({req,action:'Payroll profile submitted',detail:`Employee payroll profile ${state.completionStatus.toLowerCase()}.`,entityType:'PayrollProfile',entityId:profile._id,metadata:{completionStatus:state.completionStatus,missingCount:state.missingFields.length}});
  res.json({profile:publicPayrollProfile(profile)});
});

r.get('/profile/:id',async(req,res)=>{
  if(!admin(req,res))return;
  const employee=await User.findById(req.params.id).select('name email employeeId title active');
  if(!employee)return res.status(404).json({message:'Employee not found.'});
  const profile=await PayrollProfile.findOne({user:employee._id}).select('+encryptedPayload');
  if(!profile)return res.json({employee,profile:publicPayrollProfile(null),details:null});
  let details={};
  try{details=decryptPayrollPayload(profile.encryptedPayload,employee._id)}catch{return res.status(500).json({message:'Payroll profile could not be decrypted.'})}
  await audit({req,action:'Sensitive payroll profile viewed',detail:`Admin viewed payroll identity and banking details for ${employee.name}.`,entityType:'PayrollProfile',entityId:profile._id,metadata:{employeeId:employee.employeeId||null}});
  res.json({employee,profile:publicPayrollProfile(profile),details});
});
const parseLocalDate=v=>{if(v instanceof Date)return new Date(v);const m=String(v||'').match(/^(\d{4})-(\d{2})-(\d{2})$/);if(m)return new Date(Number(m[1]),Number(m[2])-1,Number(m[3]));const d=new Date(v);return Number.isNaN(d.getTime())?null:d};
function employeeRunView(run,userId){const row=(run.lines||[]).find(x=>String(x.employee)===String(userId));if(!row)return null;return{_id:run._id,periodStart:run.periodStart,periodEnd:run.periodEnd,payoutDate:run.payoutDate,status:run.status,currency:run.currency,finalizedAt:run.finalizedAt,paidAt:run.paidAt,calculationVersion:run.calculationVersion,totals:{grossPay:row.grossPay,deductions:row.totalDeductions,netPay:row.netPay},lines:[row]}}

r.get('/settings',async(req,res)=>{if(!admin(req,res))return;res.json({settings:await getPayrollSettings()})});
r.put('/settings',async(req,res)=>{if(!admin(req,res))return;const current=await getPayrollSettings(),allowed=['companyName','employerAddress','employerPhone','employerEmail','currency','payFrequency','nextPayoutDate','periodAnchorDate','standardDayHours','paidBreakMinutes','unpaidBreakMinutes','lunchMinutes','overtimeWeeklyHours','overtimeMultiplier','longShiftWarningHours','deductions','employerItems'];for(const k of allowed)if(req.body[k]!==undefined)current[k]=req.body[k];current.updatedBy=req.user._id;await current.save();await audit({req,action:'Payroll settings updated',detail:'Payroll calculation settings were updated.',entityType:'PayrollSettings',entityId:current._id});res.json({settings:current})});
r.get('/employees',async(req,res)=>{if(!admin(req,res))return;const users=await User.find({active:true}).select('name email employeeId title employmentType location workSchedule +baseHourlyPay +ptoAnnualHours +ptoOpeningBalanceHours').sort({name:1}).lean();res.json({employees:users})});
r.patch('/employees/:id',async(req,res)=>{if(!admin(req,res))return;const patch={};for(const k of['baseHourlyPay','ptoAnnualHours','ptoOpeningBalanceHours'])if(req.body[k]!==undefined)patch[k]=Math.max(0,Number(req.body[k])||0);if(req.body.workSchedule)patch.workSchedule=req.body.workSchedule;const employee=await User.findByIdAndUpdate(req.params.id,patch,{new:true,runValidators:true}).select('name email employeeId title employmentType location workSchedule +baseHourlyPay +ptoAnnualHours +ptoOpeningBalanceHours');if(!employee)return res.status(404).json({message:'Employee not found.'});await audit({req,action:'Employee payroll profile updated',detail:`Payroll profile updated for ${employee.name}.`,entityType:'User',entityId:employee._id});res.json({employee})});


function periodStarts(now=new Date()){
  const today=new Date(now);today.setHours(23,59,59,999);
  const week=new Date(today);const dow=(week.getDay()+6)%7;week.setDate(week.getDate()-dow);week.setHours(0,0,0,0);
  const month=new Date(today.getFullYear(),today.getMonth(),1);
  const qMonth=Math.floor(today.getMonth()/3)*3,quarter=new Date(today.getFullYear(),qMonth,1),year=new Date(today.getFullYear(),0,1);
  return {week,month,quarter,year,today};
}
async function employeePtoSnapshot(employee){
  const s=await getPayrollSettings(),year=new Date().getFullYear(),from=new Date(year,0,1),to=new Date(year,11,31,23,59,59);
  const approved=await TimeOffRequest.find({user:employee._id,status:'Approved',type:{$ne:'Unpaid'},startDate:{$lte:to},endDate:{$gte:from}}).lean();
  const used=roundMoney(approved.reduce((n,x)=>n+ptoHoursInPeriod(x,employee,s,from,to),0));
  const total=roundMoney(Number(employee.ptoOpeningBalanceHours||0)+Number(employee.ptoAnnualHours||0));
  return {annualHours:Number(employee.ptoAnnualHours||0),openingBalanceHours:Number(employee.ptoOpeningBalanceHours||0),usedHours:used,availableHours:roundMoney(Math.max(0,total-used))};
}
function lineEmployeeId(line){return String(line?.employee?._id||line?.employee||'')}
function payslipLine(run,key){return (run.lines||[]).find(x=>lineEmployeeId(x)===String(key)||String(x._id)===String(key)||String(x.employeeId||'')===String(key))}

r.get('/overview',async(req,res)=>{
  const targetId=req.query.employeeId&&req.user.role==='Admin'?req.query.employeeId:req.user._id;
  const employee=await User.findById(targetId).select('name employeeId title workSchedule +baseHourlyPay +ptoAnnualHours +ptoOpeningBalanceHours').lean();
  if(!employee)return res.status(404).json({message:'Employee not found.'});
  if(String(targetId)!==String(req.user._id)&&req.user.role!=='Admin')return res.status(403).json({message:'Compensation overview is private.'});
  const {week,month,quarter,year,today}=periodStarts();
  const [entries,runs,pto]=await Promise.all([
    TimeEntry.find({user:employee._id,status:{$in:['Closed','Adjusted']},voidedAt:null,clockIn:{$gte:year,$lte:today}}).lean(),
    PayrollRun.find({status:{$in:['Finalized','Paid']},payoutDate:{$gte:year,$lte:today},'lines.employee':employee._id}).sort({payoutDate:-1}).lean(),
    employeePtoSnapshot(employee)
  ]);
  const ranges={week,month,quarter,year};
  const periods={};
  for(const [key,start] of Object.entries(ranges)){
    const periodEntries=entries.filter(e=>new Date(e.clockIn)>=start&&new Date(e.clockIn)<=today);
    const hours=roundMoney(periodEntries.reduce((n,e)=>n+Number(e.netMinutes||0)/60,0));
    const periodRuns=runs.filter(r=>new Date(r.payoutDate)>=start&&new Date(r.payoutDate)<=today);
    let gross=0,net=0,deductions=0,paidHours=0;
    for(const run of periodRuns){const line=payslipLine(run,employee._id);if(!line)continue;gross+=Number(line.grossPay||0);net+=Number(line.netPay||0);deductions+=Number(line.totalDeductions||0);paidHours+=Number(line.totalPaidHours||0)}
    periods[key]={hours,grossPay:roundMoney(gross),netPay:roundMoney(net),deductions:roundMoney(deductions),paidHours:roundMoney(paidHours),recordedBaseValue:roundMoney(hours*Number(employee.baseHourlyPay||0))};
  }
  const latest=runs[0]?(()=>{const run=runs[0],line=payslipLine(run,employee._id);return line?{runId:run._id,payoutDate:run.payoutDate,periodStart:run.periodStart,periodEnd:run.periodEnd,status:run.status,currency:run.currency,line}:null})():null;
  res.json({employee:{_id:employee._id,name:employee.name,employeeId:employee.employeeId,title:employee.title,baseHourlyPay:Number(employee.baseHourlyPay||0)},currency:runs[0]?.currency||'CAD',periods,pto,latestPayslip:latest});
});
r.get('/pto/:id',async(req,res)=>{const self=String(req.params.id)===String(req.user._id);if(!self&&req.user.role!=='Admin')return res.status(403).json({message:'PTO balance is private.'});const u=await User.findById(req.params.id).select('name workSchedule +ptoAnnualHours +ptoOpeningBalanceHours');if(!u)return res.status(404).json({message:'Employee not found.'});const s=await getPayrollSettings(),year=new Date().getFullYear(),from=new Date(year,0,1),to=new Date(year,11,31,23,59,59);const approved=await TimeOffRequest.find({user:u._id,status:'Approved',type:{$ne:'Unpaid'},startDate:{$lte:to},endDate:{$gte:from}}).lean();const used=roundMoney(approved.reduce((n,x)=>n+ptoHoursInPeriod(x,u,s,from,to),0));const available=roundMoney((u.ptoOpeningBalanceHours||0)+(u.ptoAnnualHours||0)-used);res.json({pto:{annualHours:u.ptoAnnualHours||0,openingBalanceHours:u.ptoOpeningBalanceHours||0,usedHours:used,availableHours:Math.max(0,available)}})});

r.post('/runs/generate',async(req,res)=>{if(!admin(req,res))return;try{const start=parseLocalDate(req.body.periodStart),end=parseLocalDate(req.body.periodEnd),payout=parseLocalDate(req.body.payoutDate);if(!start||!end||!payout||end<start)return res.status(400).json({message:'Valid pay period and payout date are required.'});const run=await generatePayrollRun({periodStart:start,periodEnd:end,payoutDate:payout,generatedBy:req.user._id});await audit({req,action:'Payroll generated',detail:`Payroll draft generated for ${start.toLocaleDateString()}–${end.toLocaleDateString()}.`,entityType:'PayrollRun',entityId:run._id,metadata:{...run.totals,reconciliation:run.reconciliation}});res.status(201).json({run})}catch(err){res.status(err.status||500).json({message:err.message||'Could not generate payroll.'})}});
r.post('/runs/:id/reconcile',async(req,res)=>{if(!admin(req,res))return;const run=await PayrollRun.findById(req.params.id);if(!run)return res.status(404).json({message:'Payroll run not found.'});if(run.status!=='Draft')return res.status(409).json({message:'Only draft payroll can be reconciled.'});run.reconciliation=await reconcilePayrollPeriod({periodStart:run.periodStart,periodEnd:run.periodEnd});if(run.reconciliation.ready){run.status='Ready';run.reviewedAt=new Date()}await run.save();await audit({req,action:'Payroll reconciled',detail:run.reconciliation.ready?'Payroll passed reconciliation.':'Payroll reconciliation found unresolved exceptions.',entityType:'PayrollRun',entityId:run._id,metadata:run.reconciliation});res.json({run})});
r.get('/runs',async(req,res)=>{
  if(req.user.role==='Admin'){
    const employeeId=String(req.query.employeeId||'').trim();
    if(employeeId){
      const employee=await User.findById(employeeId).select('name employeeId title').lean();
      if(!employee)return res.status(404).json({message:'Employee not found.'});
      const raw=await PayrollRun.find({'lines.employee':employee._id,status:{$in:['Finalized','Paid']}}).sort({payoutDate:-1}).limit(60).lean();
      return res.json({employee,runs:raw.map(run=>employeeRunView(run,employee._id)).filter(Boolean)});
    }
    const runs=await PayrollRun.find().sort({payoutDate:-1}).limit(50).lean();return res.json({runs});
  }
  const runs=await PayrollRun.find({'lines.employee':req.user._id,status:{$in:['Finalized','Paid']}}).sort({payoutDate:-1}).limit(24).lean();res.json({runs:runs.map(run=>employeeRunView(run,req.user._id)).filter(Boolean)});
});
r.get('/runs/:id',async(req,res)=>{const run=await PayrollRun.findById(req.params.id).lean();if(!run)return res.status(404).json({message:'Payroll run not found.'});if(req.user.role==='Admin')return res.json({run});if(!['Finalized','Paid'].includes(run.status))return res.status(403).json({message:'Payslip is not available yet.'});const safe=employeeRunView(run,req.user._id);if(!safe)return res.status(403).json({message:'Payslip is private.'});res.json({run:safe})});

r.post('/adjustments',async(req,res)=>{if(!admin(req,res))return;const employee=await User.findById(req.body.employeeId).select('name');if(!employee)return res.status(404).json({message:'Employee not found.'});const reason=String(req.body.reason||'').trim();if(reason.length<5)return res.status(400).json({message:'A clear retro-adjustment reason is required.'});const adjustment=await PayrollAdjustment.create({employee:employee._id,sourcePayrollRun:req.body.sourcePayrollRun||null,sourceTimeEntry:req.body.sourceTimeEntry||null,kind:req.body.kind||'Hours',hours:Number(req.body.hours||0),amount:Number(req.body.amount||0),reason,createdBy:req.user._id});await audit({req,action:'Payroll retro adjustment created',detail:`${employee.name}: ${reason}`,entityType:'PayrollAdjustment',entityId:adjustment._id});res.status(201).json({adjustment})});
r.get('/adjustments',async(req,res)=>{if(!admin(req,res))return;res.json({adjustments:await PayrollAdjustment.find().populate('employee','name employeeId').sort({createdAt:-1}).limit(100).lean()})});


async function payslipYtd(run,line){
  const employeeId=lineEmployeeId(line),year=new Date(run.payoutDate).getFullYear(),from=new Date(year,0,1),through=dayEnd(run.payoutDate);
  const runs=await PayrollRun.find({status:{$in:['Finalized','Paid']},payoutDate:{$gte:from,$lte:through},'lines.employee':employeeId}).sort({payoutDate:1}).lean();
  const ytd={grossPay:0,netPay:0,totalDeductions:0,totalPaidHours:0,regularHours:0,overtimeHours:0,ptoHours:0};
  for(const r of runs){const row=payslipLine(r,employeeId);if(!row)continue;for(const k of Object.keys(ytd))ytd[k]+=Number(row[k]||0)}
  for(const k of Object.keys(ytd))ytd[k]=roundMoney(ytd[k]);
  return ytd;
}
async function payslipEmployer(line,run){
  const [settings,employee]=await Promise.all([getPayrollSettings(),User.findById(lineEmployeeId(line)).select('name email employeeId title location').lean()]);
  return {companyName:run.settingsSnapshot?.companyName||settings.companyName,address:run.settingsSnapshot?.employerAddress||settings.employerAddress,phone:run.settingsSnapshot?.employerPhone||settings.employerPhone,email:run.settingsSnapshot?.employerEmail||settings.employerEmail,employee};
}

function pdfName(value){return String(value||'payroll').replace(/[^a-z0-9._-]+/gi,'-').replace(/-+/g,'-')}
function sendPdf(res,buffer,name){res.setHeader('Content-Type','application/pdf');res.setHeader('Content-Disposition',`attachment; filename="${pdfName(name)}.pdf"`);res.setHeader('Cache-Control','private, no-store');res.setHeader('X-Content-Type-Options','nosniff');return res.send(buffer)}
r.get('/runs/:id/pdf',async(req,res)=>{if(!admin(req,res))return;const run=await PayrollRun.findById(req.params.id).lean();if(!run)return res.status(404).json({message:'Payroll run not found.'});if(!['Finalized','Paid'].includes(run.status))return res.status(409).json({message:'Finalize payroll before exporting the company payroll PDF.'});const settings=await getPayrollSettings();const pages=payrollSlipPages(run,run.lines||[],{company:true,employer:{companyName:run.settingsSnapshot?.companyName||settings.companyName,address:run.settingsSnapshot?.employerAddress||settings.employerAddress,phone:run.settingsSnapshot?.employerPhone||settings.employerPhone,email:run.settingsSnapshot?.employerEmail||settings.employerEmail}});await audit({req,action:'Company payroll PDF exported',detail:`Company payroll PDF exported for payout ${new Date(run.payoutDate).toLocaleDateString()}.`,entityType:'PayrollRun',entityId:run._id});return sendPdf(res,createTextPdf(pages),`xynysys-payroll-${new Date(run.payoutDate).toISOString().slice(0,10)}`)});
r.get('/runs/:id/payslip/:employeeId/pdf',async(req,res)=>{const run=await PayrollRun.findById(req.params.id).lean();if(!run)return res.status(404).json({message:'Payroll run not found.'});if(!['Finalized','Paid'].includes(run.status))return res.status(409).json({message:'Finalize payroll before downloading payslips.'});const key=String(req.params.employeeId),line=payslipLine(run,key);if(!line)return res.status(404).json({message:'Payslip not found for this employee in this pay run.'});const self=lineEmployeeId(line)===String(req.user._id);if(!self&&req.user.role!=='Admin')return res.status(403).json({message:'Payslip is private.'});const [ytd,employer]=await Promise.all([payslipYtd(run,line),payslipEmployer(line,run)]);const pages=payrollSlipPages(run,[line],{ytdByEmployee:{[lineEmployeeId(line)]:ytd},employer});await audit({req,action:'Payslip PDF exported',detail:`Payslip PDF exported for ${line.employeeName}.`,entityType:'PayrollRun',entityId:run._id,metadata:{employeeId:lineEmployeeId(line),lineId:line._id}});return sendPdf(res,createTextPdf(pages),`payslip-${line.employeeId||line.employeeName}-${new Date(run.payoutDate).toISOString().slice(0,10)}`)});

r.post('/runs/:id/finalize',async(req,res)=>{if(!admin(req,res))return;const run=await PayrollRun.findById(req.params.id);if(!run)return res.status(404).json({message:'Payroll run not found.'});if(!['Draft','Ready'].includes(run.status))return res.status(409).json({message:'Only a draft/ready payroll can be finalized.'});run.reconciliation=await reconcilePayrollPeriod({periodStart:run.periodStart,periodEnd:run.periodEnd});if(!run.reconciliation.ready)return res.status(409).json({message:'Payroll has unresolved critical exceptions. Resolve them and reconcile again.',reconciliation:run.reconciliation});run.status='Finalized';run.reviewedAt=run.reviewedAt||new Date();run.finalizedAt=new Date();await run.save();await lockPayrollInputs(run);await audit({req,action:'Payroll finalized',detail:`Payroll finalized and source attendance/PTO locked for payout ${run.payoutDate.toLocaleDateString()}.`,entityType:'PayrollRun',entityId:run._id});res.json({run})});
r.post('/runs/:id/paid',async(req,res)=>{if(!admin(req,res))return;const run=await PayrollRun.findById(req.params.id);if(!run)return res.status(404).json({message:'Payroll run not found.'});if(run.status!=='Finalized')return res.status(409).json({message:'Only finalized payroll can be marked paid.'});run.status='Paid';run.paidAt=new Date();await run.save();await audit({req,action:'Payroll marked paid',detail:`Payroll marked paid for ${run.payoutDate.toLocaleDateString()}.`,entityType:'PayrollRun',entityId:run._id});res.json({run})});
export default r;
