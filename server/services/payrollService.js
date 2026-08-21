import User from '../models/User.js';
import TimeEntry from '../models/TimeEntry.js';
import TimeOffRequest from '../models/TimeOffRequest.js';
import PayrollSettings from '../models/PayrollSettings.js';
import PayrollRun from '../models/PayrollRun.js';
import PayrollAdjustment from '../models/PayrollAdjustment.js';
import Activity from '../models/Activity.js';
import Notification from '../models/Notification.js';

export const roundMoney=n=>Math.round((Number(n)||0)*100)/100;
export const dayEnd=d=>{const x=new Date(d);x.setHours(23,59,59,999);return x};
export const dayStart=d=>{const x=new Date(d);x.setHours(0,0,0,0);return x};

export async function getPayrollSettings(){
  return PayrollSettings.findOneAndUpdate({singleton:'default'},{$setOnInsert:{singleton:'default'}},{new:true,upsert:true,setDefaultsOnInsert:true});
}

export function paidMinutes(entry){
  const start=new Date(entry.clockIn),end=new Date(entry.clockOut||Date.now());
  let mins=Math.max(0,Math.round((end-start)/60000));
  for(const a of entry.activities||[]){
    const ae=new Date(a.endedAt||end),as=new Date(a.startedAt);
    const dur=Math.max(0,Math.round((ae-as)/60000));
    if(a.countsAsWork===false){
      if(a.type==='Break'&&String(a.code||'').toUpperCase()==='BRK-P')continue;
      mins-=dur;
    }
  }
  for(const b of entry.breaks||[]){
    const be=new Date(b.endedAt||end),bs=new Date(b.startedAt);
    mins-=Math.max(0,Math.round((be-bs)/60000));
  }
  return Math.max(0,mins);
}

const scheduleKey=['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
export function scheduledHoursForDate(employee,date,settings){
  const rule=employee?.workSchedule?.[scheduleKey[new Date(date).getDay()]];
  if(rule)return rule.enabled?Number(rule.hours||0):0;
  const day=new Date(date).getDay();
  return day===0||day===6?0:Number(settings.standardDayHours||8);
}

export function ptoHoursInPeriod(request,employee,settings,periodStart,periodEnd){
  if(request.type==='Unpaid')return 0;
  const from=new Date(Math.max(dayStart(request.startDate),dayStart(periodStart)));
  const to=new Date(Math.min(dayStart(request.endDate),dayStart(periodEnd)));
  if(to<from)return 0;
  let total=0;
  for(const cursor=new Date(from);cursor<=to;cursor.setDate(cursor.getDate()+1)){
    let hours=scheduledHoursForDate(employee,cursor,settings);
    if(dayStart(request.startDate).getTime()===dayStart(request.endDate).getTime()&&request.portion!=='Full day')hours/=2;
    total+=hours;
  }
  return roundMoney(total);
}

function weekStartMonday(value){
  const d=dayStart(value),day=d.getDay();
  d.setDate(d.getDate()-(day===0?6:day-1));
  return d;
}

export function splitRegularAndOvertime(entries,settings,periodStart=null,periodEnd=null){
  const threshold=Math.max(0,Number(settings.overtimeWeeklyHours??44));
  const start=periodStart?dayStart(periodStart):null,end=periodEnd?dayEnd(periodEnd):null;
  const weekly=new Map();
  for(const entry of entries||[]){
    const key=weekStartMonday(entry.clockIn).toISOString().slice(0,10),arr=weekly.get(key)||[];
    arr.push(entry);weekly.set(key,arr);
  }
  let regular=0,overtime=0;
  for(const weekEntries of weekly.values()){
    weekEntries.sort((a,b)=>new Date(a.clockIn)-new Date(b.clockIn));
    let cumulative=0;
    for(const entry of weekEntries){
      const hours=paidMinutes(entry)/60;
      const entryRegular=Math.max(0,Math.min(hours,threshold-cumulative));
      const entryOvertime=Math.max(0,hours-entryRegular);
      cumulative+=hours;
      const at=new Date(entry.clockIn);
      if((!start||at>=start)&&(!end||at<=end)){
        regular+=entryRegular;
        overtime+=entryOvertime;
      }
    }
  }
  return {regularHours:roundMoney(regular),overtimeHours:roundMoney(overtime)};
}

export async function reconcilePayrollPeriod({periodStart,periodEnd,settings=null}){
  const s=settings||await getPayrollSettings(),start=dayStart(periodStart),end=dayEnd(periodEnd),longMinutes=Number(s.longShiftWarningHours||12)*60;
  const [open,long,overlapCandidates,pendingCorrections,pendingLeave,employees]=await Promise.all([
    TimeEntry.find({status:'Open',clockIn:{$lte:end}}).populate('user','name employeeId').lean(),
    TimeEntry.find({status:{$in:['Closed','Adjusted']},clockIn:{$gte:start,$lte:end},totalMinutes:{$gt:longMinutes}}).populate('user','name employeeId').lean(),
    TimeEntry.find({status:{$in:['Closed','Adjusted']},clockIn:{$lte:end},clockOut:{$gte:start}}).sort({user:1,clockIn:1}).lean(),
    TimeEntry.find({clockIn:{$lte:end},'corrections.status':'Pending'}).populate('user','name employeeId').lean(),
    TimeOffRequest.find({status:'Pending',startDate:{$lte:end},endDate:{$gte:start}}).populate('user','name employeeId').lean(),
    User.find({active:true}).select('name employeeId +baseHourlyPay').lean()
  ]);
  const overlaps=[];
  const byUser=new Map();
  for(const e of overlapCandidates){const k=String(e.user);const arr=byUser.get(k)||[];arr.push(e);byUser.set(k,arr)}
  for(const arr of byUser.values())for(let i=1;i<arr.length;i++){const prev=arr[i-1],cur=arr[i];if(prev.clockOut&&new Date(cur.clockIn)<new Date(prev.clockOut))overlaps.push({entryId:cur._id,previousEntryId:prev._id,user:cur.user})}
  const missingPayRates=employees.filter(x=>!(Number(x.baseHourlyPay)>0)).map(x=>({user:x._id,name:x.name,employeeId:x.employeeId}));
  const critical=[];const warnings=[];
  open.forEach(x=>critical.push({type:'OPEN_SHIFT',message:`${x.user?.name||'Employee'} has an open shift in or before this pay period.`,entryId:x._id}));
  overlaps.forEach(x=>critical.push({type:'OVERLAPPING_SHIFT',message:'Overlapping attendance records detected.',entryId:x.entryId}));
  pendingCorrections.forEach(x=>critical.push({type:'PENDING_CORRECTION',message:`${x.user?.name||'Employee'} has a pending attendance correction.`,entryId:x._id}));
  pendingLeave.forEach(x=>critical.push({type:'PENDING_LEAVE',message:`${x.user?.name||'Employee'} has pending time off overlapping this pay period.`,requestId:x._id}));
  missingPayRates.forEach(x=>warnings.push({type:'MISSING_PAY_RATE',message:`${x.name} has no base hourly pay and will be excluded.`,userId:x.user}));
  long.forEach(x=>warnings.push({type:'LONG_SHIFT',message:`${x.user?.name||'Employee'} has a shift longer than ${s.longShiftWarningHours||12} hours.`,entryId:x._id}));
  return {ready:critical.length===0,critical,warnings,counts:{critical:critical.length,warnings:warnings.length,openShifts:open.length,pendingCorrections:pendingCorrections.length,pendingLeave:pendingLeave.length,missingPayRates:missingPayRates.length}};
}

export async function generatePayrollRun({periodStart,periodEnd,payoutDate,generatedBy=null}){
  const start=dayStart(periodStart),end=dayEnd(periodEnd),payout=dayStart(payoutDate);
  if([start,end,payout].some(x=>Number.isNaN(x.getTime()))||end<start){const error=new Error('Valid pay period and payout date are required.');error.status=400;throw error}
  const existing=await PayrollRun.findOne({periodStart:start,periodEnd:end,payoutDate:payout});
  if(existing&&existing.status!=='Draft'){const error=new Error('Reviewed, finalized or paid payroll cannot be regenerated. Create a retro adjustment instead.');error.status=409;throw error}
  const settings=await getPayrollSettings();
  const reconciliation=await reconcilePayrollPeriod({periodStart:start,periodEnd:end,settings});
  const employees=await User.find({active:true,baseHourlyPay:{$gt:0}}).select('name employeeId workSchedule +baseHourlyPay +ptoAnnualHours +ptoOpeningBalanceHours').lean();
  const lines=[];
  for(const employee of employees){
    // Overtime is a work-week calculation. Pull attendance from the Monday that
    // begins the first overlapping work week so hours before a mid-week pay
    // period boundary still count toward the 44-hour threshold.
    const overtimeLookbackStart=weekStartMonday(start);
    const [weeklyEntries,leave,adjustments]=await Promise.all([
      TimeEntry.find({user:employee._id,status:{$in:['Closed','Adjusted']},voidedAt:null,clockIn:{$gte:overtimeLookbackStart,$lte:end}}).lean(),
      TimeOffRequest.find({user:employee._id,status:'Approved',type:{$ne:'Unpaid'},payrollState:'Eligible',startDate:{$lte:end},endDate:{$gte:start}}).lean(),
      PayrollAdjustment.find({employee:employee._id,status:'Pending'}).lean()
    ]);
    const entries=weeklyEntries.filter(x=>x.payrollState==='Eligible'&&new Date(x.clockIn)>=start&&new Date(x.clockIn)<=end);
    const {regularHours,overtimeHours}=splitRegularAndOvertime(weeklyEntries,settings,start,end);
    const ptoHours=roundMoney(leave.reduce((n,x)=>n+ptoHoursInPeriod(x,employee,settings,start,end),0));
    const rate=roundMoney(employee.baseHourlyPay),otRate=roundMoney(rate*Number(settings.overtimeMultiplier||1.5));
    const regularPay=roundMoney(regularHours*rate),overtimePay=roundMoney(overtimeHours*otRate),ptoPay=roundMoney(ptoHours*rate);
    const adjustmentPay=roundMoney(adjustments.reduce((n,x)=>n+(x.kind==='Hours'?Number(x.hours||0)*rate:Number(x.amount||0)),0));
    const grossPay=roundMoney(regularPay+overtimePay+ptoPay+adjustmentPay);
    const deductions=(settings.deductions||[]).filter(x=>x.enabled).map(x=>({code:String(x.code||'').trim(),label:String(x.label||'').trim(),rate:Number(x.rate)||0,amount:roundMoney(grossPay*(Number(x.rate)||0)/100)}));
    const totalDeductions=roundMoney(deductions.reduce((n,x)=>n+x.amount,0)),netPay=roundMoney(Math.max(0,grossPay-totalDeductions));
    lines.push({employee:employee._id,employeeName:employee.name,employeeId:employee.employeeId,hourlyRate:rate,overtimeRate:otRate,regularHours,overtimeHours,ptoHours,totalPaidHours:roundMoney(regularHours+overtimeHours+ptoHours),regularPay,overtimePay,ptoPay,grossPay,deductions,totalDeductions,netPay,description:`${regularHours} regular hrs + ${overtimeHours} OT hrs + ${ptoHours} PTO hrs${adjustmentPay?` + ${adjustmentPay.toFixed(2)} retro adjustment`:''}`,attendanceEntryIds:entries.map(x=>x._id),timeOffRequestIds:leave.map(x=>x._id),adjustmentIds:adjustments.map(x=>x._id)});
  }
  const totals={grossPay:roundMoney(lines.reduce((n,x)=>n+x.grossPay,0)),deductions:roundMoney(lines.reduce((n,x)=>n+x.totalDeductions,0)),netPay:roundMoney(lines.reduce((n,x)=>n+x.netPay,0))};
  return PayrollRun.findOneAndUpdate({periodStart:start,periodEnd:end,payoutDate:payout},{periodStart:start,periodEnd:end,payoutDate:payout,status:'Draft',currency:settings.currency,settingsSnapshot:settings.toObject(),calculationVersion:settings.calculationVersion||'XCP-2026.08',reconciliation,lines,totals,generatedBy},{new:true,upsert:true,runValidators:true,setDefaultsOnInsert:true});
}

export async function lockPayrollInputs(run){
  const attendanceIds=[...new Set((run.lines||[]).flatMap(x=>(x.attendanceEntryIds||[]).map(String)))];
  const leaveIds=[...new Set((run.lines||[]).flatMap(x=>(x.timeOffRequestIds||[]).map(String)))];
  const adjustmentIds=[...new Set((run.lines||[]).flatMap(x=>(x.adjustmentIds||[]).map(String)))];
  const now=new Date();
  await Promise.all([
    attendanceIds.length?TimeEntry.updateMany({_id:{$in:attendanceIds}},{$set:{payrollState:'Locked',payrollRun:run._id,payrollLockedAt:now}}):null,
    leaveIds.length?TimeOffRequest.updateMany({_id:{$in:leaveIds}},{$set:{payrollState:'Locked',payrollRun:run._id,payrollLockedAt:now}}):null,
    adjustmentIds.length?PayrollAdjustment.updateMany({_id:{$in:adjustmentIds}},{$set:{status:'Applied',appliedPayrollRun:run._id,appliedAt:now}}):null
  ]);
}

export function scheduledPeriod(settings,payoutDate){
  const payout=dayStart(payoutDate),end=new Date(payout);end.setDate(end.getDate()-1);end.setHours(23,59,59,999);
  let start=settings.periodAnchorDate?new Date(settings.periodAnchorDate):null;
  if(!start||Number.isNaN(start.getTime())||start>end){start=dayStart(end);const days=settings.payFrequency==='Weekly'?7:settings.payFrequency==='Biweekly'?14:settings.payFrequency==='Semi-monthly'?15:null;if(days)start.setDate(start.getDate()-(days-1));else start=new Date(end.getFullYear(),end.getMonth(),1)}
  return {periodStart:dayStart(start),periodEnd:end,payoutDate:payout};
}
export function advancePayoutDate(settings,current){const d=dayStart(current);if(settings.payFrequency==='Weekly')d.setDate(d.getDate()+7);else if(settings.payFrequency==='Biweekly')d.setDate(d.getDate()+14);else if(settings.payFrequency==='Semi-monthly'){if(d.getDate()<=15)d.setDate(new Date(d.getFullYear(),d.getMonth()+1,0).getDate());else d.setMonth(d.getMonth()+1,15)}else d.setMonth(d.getMonth()+1);return d}
export async function runScheduledPayroll(){
  const settings=await getPayrollSettings();if(!settings.nextPayoutDate)return {generated:0};
  let next=dayStart(settings.nextPayoutDate),today=dayEnd(new Date()),generated=0;
  for(let i=0;i<12&&next<=today;i++){
    const period=scheduledPeriod(settings,next),existing=await PayrollRun.findOne({periodStart:period.periodStart,periodEnd:period.periodEnd,payoutDate:period.payoutDate}).lean();
    if(!existing){const run=await generatePayrollRun({...period,generatedBy:null});generated++;await Activity.create({type:'system',action:'Scheduled payroll draft generated',detail:`Payroll draft generated for payout ${period.payoutDate.toLocaleDateString()}.`,entityType:'PayrollRun',entityId:run._id}).catch(()=>{});const admins=await User.find({active:true,role:'Admin'}).select('_id').lean();if(admins.length)await Notification.insertMany(admins.map(a=>({user:a._id,type:'system',title:'Payroll draft ready',body:`Payroll draft for ${period.payoutDate.toLocaleDateString()} is ready for reconciliation.`,href:'/payroll'}))).catch(()=>{})}
    next=advancePayoutDate(settings,next);
  }
  settings.nextPayoutDate=next;await settings.save();return {generated,nextPayoutDate:next};
}
