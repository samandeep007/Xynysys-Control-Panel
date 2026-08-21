import { Router } from 'express';
import mongoose from 'mongoose';
import { auth } from '../middleware/auth.js';
import TimeEntry from '../models/TimeEntry.js';
import TimeOffRequest from '../models/TimeOffRequest.js';
import CalendarEvent from '../models/CalendarEvent.js';
import User from '../models/User.js';
import Notification from '../models/Notification.js';
import PayrollSettings from '../models/PayrollSettings.js';
import PayrollAdjustment from '../models/PayrollAdjustment.js';
import { audit } from '../utils/audit.js';
import { workforceScopeQuery, employeeWithinManagedScope } from '../utils/workforceAccess.js';
import { activityDuration, computeAttendance as compute, closeOpenShift } from '../services/attendanceLifecycle.js';

const r=Router();
r.use(auth);
const id=v=>String(v?._id||v||'');
const DAY=24*60*60*1000;
const attendanceManager=user=>['Admin','Project Manager'].includes(user?.role);

const ACTIVITY_TYPES={
  Break:{code:'BRK-P',countsAsWork:true},
  Lunch:{code:'MEAL',countsAsWork:false},
  Meeting:{code:'MTG',countsAsWork:true},
  Training:{code:'TRN',countsAsWork:true},
  Coaching:{code:'COA',countsAsWork:true},
  Other:{code:'OTH',countsAsWork:true}
};


function localBoundary(value,endOfDay=false){
  const raw=String(value||'');
  const m=raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const d=m?new Date(Number(m[1]),Number(m[2])-1,Number(m[3])):new Date(value);
  if(Number.isNaN(d.getTime()))return null;
  if(endOfDay)d.setHours(23,59,59,999);else d.setHours(0,0,0,0);
  return d;
}
function parseRange(req,days=14){
  const to=req.query.to?localBoundary(req.query.to,true):(()=>{const d=new Date();d.setHours(23,59,59,999);return d})();
  const from=req.query.from?localBoundary(req.query.from,false):new Date(to.getTime()-days*DAY);
  if(!from||!to||from>to)return null;
  return {from,to};
}

function summary(entries){
  const rows=entries.map(e=>({...compute(e),status:e.status}));
  const net=rows.reduce((s,x)=>s+x.netMinutes,0);
  const br=rows.reduce((s,x)=>s+x.breakMinutes,0);
  return {entries:entries.length,netMinutes:net,breakMinutes:br,hours:Number((net/60).toFixed(2))};
}

async function scopeFor(user){
  return workforceScopeQuery(user);
}

async function canManage(manager,target){
  return employeeWithinManagedScope(manager,target);
}

async function notifyManagers(target,title,body){
  const recipients=[];
  if(target.manager)recipients.push(target.manager);
  const admins=await User.find({active:true,role:'Admin'}).select('_id').lean();
  recipients.push(...admins.map(x=>x._id));
  const unique=[...new Set(recipients.map(id))];
  if(unique.length)await Notification.insertMany(unique.map(user=>({user,type:'system',title,body,href:'/attendance'}))).catch(()=>{});
}


function emitAttendance(req,userId,entry){
  const io=req.app.get('io');
  if(!io)return;
  io.to(`user:${userId}`).emit('attendance:updated',{entry});
  io.to('role:Admin').emit('attendance:updated',{entry,userId:String(userId)});
  io.to('role:Project Manager').emit('attendance:updated',{refresh:true});
}



function dateOnly(value){
  const d=new Date(value);
  if(Number.isNaN(d.getTime()))return null;
  d.setHours(0,0,0,0);
  return d;
}

function businessDays(start,end,portion='Full day'){
  let count=0;
  const cursor=new Date(start);
  while(cursor<=end){
    const day=cursor.getDay();
    if(day!==0&&day!==6)count+=1;
    cursor.setDate(cursor.getDate()+1);
  }
  if(start.getTime()===end.getTime()&&portion!=='Full day')return 0.5;
  return Math.max(0.5,count||1);
}

async function ptoAvailability(userId,{excludeRequestId=null}={}){
  const [user,payroll]=await Promise.all([
    User.findById(userId).select('name +ptoAnnualHours +ptoOpeningBalanceHours').lean(),
    PayrollSettings.findOne({singleton:'default'}).lean()
  ]);
  if(!user)return null;
  const year=new Date().getFullYear(),from=new Date(year,0,1),to=new Date(year,11,31,23,59,59);
  const filter={user:userId,status:'Approved',type:{$ne:'Unpaid'},startDate:{$lte:to},endDate:{$gte:from}};
  if(excludeRequestId)filter._id={$ne:excludeRequestId};
  const approved=await TimeOffRequest.find(filter).lean();
  const standardDayHours=Number(payroll?.standardDayHours||8);
  const usedHours=approved.reduce((sum,item)=>sum+Number(item.requestedDays||0)*standardDayHours,0);
  const entitlement=Number(user.ptoOpeningBalanceHours||0)+Number(user.ptoAnnualHours||0);
  return {entitlementHours:entitlement,usedHours:Number(usedHours.toFixed(2)),availableHours:Number(Math.max(0,entitlement-usedHours).toFixed(2)),standardDayHours};
}

async function createLeaveCalendar(request,reviewer){
  if(request.calendarEvent)return request.calendarEvent;
  const user=await User.findById(request.user).select('name team').lean();
  if(!user)return null;
  const end=new Date(request.endDate);end.setHours(23,59,59,999);
  const event=await CalendarEvent.create({
    title:`Time off · ${user.name}`,
    description:`${request.type}${request.portion!=='Full day'?` · ${request.portion}`:''}`,
    type:'Other',startAt:request.startDate,endAt:end,allDay:true,
    team:user.team||null,assignees:[request.user],createdBy:reviewer._id,visibility:'private'
  });
  request.calendarEvent=event._id;
  await request.save();
  return event._id;
}

r.get('/status',async(req,res)=>{
  const current=await TimeEntry.findOne({user:req.user._id,status:'Open'}).lean();
  res.json({current:current?{...current,...compute(current)}:null});
});


r.get('/today',async(req,res)=>{
  const from=new Date(req.query.from),to=new Date(req.query.to);
  if(Number.isNaN(from.getTime())||Number.isNaN(to.getTime())||to<=from){
    return res.status(400).json({message:'Valid local-day boundaries are required.'});
  }
  const entries=await TimeEntry.find({
    user:req.user._id,
    clockIn:{$gte:from,$lte:to}
  }).sort({clockIn:1}).lean();
  const current=entries.find(x=>x.status==='Open')||await TimeEntry.findOne({user:req.user._id,status:'Open'}).lean();
  const rows=entries.map(e=>({...e,...compute(e)}));
  const currentRow=current?{...current,...compute(current)}:null;
  if(currentRow&&!rows.some(x=>id(x._id)===id(currentRow._id)))rows.push(currentRow);
  rows.sort((a,b)=>new Date(a.clockIn)-new Date(b.clockIn));
  res.json({
    dateFrom:from,
    dateTo:to,
    entries:rows,
    current:currentRow,
    summary:summary(rows),
    serverTime:new Date()
  });
});

r.get('/me',async(req,res)=>{
  const range=parseRange(req,14); if(!range)return res.status(400).json({message:'Invalid date range.'});
  const entries=await TimeEntry.find({user:req.user._id,clockIn:{$gte:range.from,$lte:range.to}}).sort({clockIn:-1}).lean();
  const current=entries.find(x=>x.status==='Open')||await TimeEntry.findOne({user:req.user._id,status:'Open'}).lean();
  res.json({entries:entries.map(e=>({...e,...compute(e)})),current:current?{...current,...compute(current)}:null,summary:summary(entries),range});
});

r.post('/clock-in',async(req,res)=>{
  if(req.user.role==='Auditor')return res.status(403).json({message:'Auditor access is read-only.'});
  if(req.user.employmentStatus!=='Active')return res.status(409).json({message:'Only active employees can clock in.'});
  const existing=await TimeEntry.findOne({user:req.user._id,status:'Open'});
  if(existing)return res.status(409).json({message:'You are already clocked in.',entry:existing});
  try{
    const startedAt=new Date();
    const entry=await TimeEntry.create({user:req.user._id,clockIn:startedAt,source:'Web',note:String(req.body.note||'').trim().slice(0,500),activities:[{startedAt,endedAt:startedAt,type:'Shift',code:'CLK-IN',note:'Shift started',countsAsWork:true,durationMinutes:0},{startedAt,type:'Shift',code:'WORK',note:'Working',countsAsWork:true,durationMinutes:0}]});
    await audit({req,action:'Clocked in',detail:`${req.user.name} started a shift.`,entityType:'TimeEntry',entityId:entry._id});
    const payload={...entry.toObject(),...compute(entry)};emitAttendance(req,req.user._id,payload);
    res.status(201).json({entry:payload});
  }catch(err){
    if(err?.code===11000)return res.status(409).json({message:'You are already clocked in.'});
    throw err;
  }
});


r.post('/activity/start',async(req,res)=>{
  if(req.user.role==='Auditor')return res.status(403).json({message:'Auditor access is read-only.'});
  const entry=await TimeEntry.findOne({user:req.user._id,status:'Open'});
  if(!entry)return res.status(409).json({message:'Clock in before starting an activity.'});

  const transitionAt=new Date();
  const active=[...(entry.activities||[])].reverse().find(a=>!a.endedAt);
  const legacyActive=[...(entry.breaks||[])].reverse().find(b=>!b.endedAt);
  if(legacyActive)legacyActive.endedAt=transitionAt;
  if(active){active.endedAt=transitionAt;active.durationMinutes=activityDuration(active,transitionAt);}

  const type=ACTIVITY_TYPES[req.body.type]?req.body.type:'Other';
  const definition={...ACTIVITY_TYPES[type]};
  const requestedCode=String(req.body.code||definition.code).trim().toUpperCase().replace(/[^A-Z0-9_-]/g,'').slice(0,20);
  const code=requestedCode||definition.code;
  if(type==='Break')definition.countsAsWork=code==='BRK-P';
  const note=String(req.body.note||'').trim().slice(0,250);

  entry.activities.push({
    startedAt:transitionAt,
    type,
    code,
    note,
    countsAsWork:definition.countsAsWork,
    durationMinutes:0
  });
  await entry.save();
  const started=entry.activities.at(-1);
  if(active)await audit({req,action:'Attendance activity transitioned',detail:`${req.user.name} switched from ${active.type.toLowerCase()} (${active.code}) to ${type.toLowerCase()} (${code}) after ${active.durationMinutes} minute${active.durationMinutes===1?'':'s'}.`,entityType:'TimeEntry',entityId:entry._id,metadata:{fromActivityId:active._id,fromCode:active.code,toActivityId:started._id,toCode:code,durationMinutes:active.durationMinutes}});
  if(legacyActive)await audit({req,action:'Attendance legacy break auto-ended',detail:`${req.user.name}'s legacy break ended when ${code} started.`,entityType:'TimeEntry',entityId:entry._id});

  await audit({
    req,
    action:'Attendance activity started',
    detail:`${req.user.name} started ${type.toLowerCase()} (${code}).`,
    entityType:'TimeEntry',
    entityId:entry._id,
    metadata:{activityId:started._id,type,code,countsAsWork:definition.countsAsWork}
  });

  const payload={...entry.toObject(),...compute(entry)};emitAttendance(req,req.user._id,payload);
  res.status(201).json({entry:payload,activity:started});
});

r.post('/activity/end',async(req,res)=>{
  if(req.user.role==='Auditor')return res.status(403).json({message:'Auditor access is read-only.'});
  const entry=await TimeEntry.findOne({user:req.user._id,status:'Open'});
  if(!entry)return res.status(409).json({message:'No active shift.'});

  const active=[...(entry.activities||[])].reverse().find(a=>!a.endedAt);
  if(!active)return res.status(409).json({message:'No active coded activity.'});

  active.endedAt=new Date();
  active.durationMinutes=activityDuration(active,active.endedAt);
  if(active.code!=='WORK')entry.activities.push({startedAt:active.endedAt,type:'Shift',code:'WORK',note:'Resumed work',countsAsWork:true,durationMinutes:0});
  await entry.save();

  await audit({
    req,
    action:'Attendance activity ended',
    detail:`${req.user.name} ended ${active.type.toLowerCase()} (${active.code}) after ${active.durationMinutes} minute${active.durationMinutes===1?'':'s'}${active.code!=='WORK'?' and resumed work':''}.`,
    entityType:'TimeEntry',
    entityId:entry._id,
    metadata:{activityId:active._id,type:active.type,code:active.code,durationMinutes:active.durationMinutes,countsAsWork:active.countsAsWork}
  });
  const payload={...entry.toObject(),...compute(entry)};emitAttendance(req,req.user._id,payload);
  res.json({entry:payload,activity:active});
});

r.post('/break/start',async(req,res)=>{
  if(req.user.role==='Auditor')return res.status(403).json({message:'Auditor access is read-only.'});
  const entry=await TimeEntry.findOne({user:req.user._id,status:'Open'});
  if(!entry)return res.status(409).json({message:'Clock in before starting a break.'});
  if(entry.breaks.some(b=>!b.endedAt))return res.status(409).json({message:'A break is already active.'});
  if((entry.activities||[]).some(a=>!a.endedAt))return res.status(409).json({message:'End the active coded activity before starting a legacy break.'});
  entry.breaks.push({startedAt:new Date(),type:req.body.type==='Meal'?'Meal':'Break',note:String(req.body.note||'').trim().slice(0,250)});
  await entry.save();
  await audit({req,action:'Break started',detail:`${req.user.name} started a ${entry.breaks.at(-1).type.toLowerCase()}.`,entityType:'TimeEntry',entityId:entry._id});
  res.json({entry:{...entry.toObject(),...compute(entry)}});
});

r.post('/break/end',async(req,res)=>{
  if(req.user.role==='Auditor')return res.status(403).json({message:'Auditor access is read-only.'});
  const entry=await TimeEntry.findOne({user:req.user._id,status:'Open'});
  if(!entry)return res.status(409).json({message:'No active shift.'});
  const active=[...entry.breaks].reverse().find(b=>!b.endedAt);
  if(!active)return res.status(409).json({message:'No active break.'});
  active.endedAt=new Date();
  await entry.save();
  await audit({req,action:'Break ended',detail:`${req.user.name} returned from break.`,entityType:'TimeEntry',entityId:entry._id});
  res.json({entry:{...entry.toObject(),...compute(entry)}});
});

r.post('/clock-out',async(req,res)=>{
  if(req.user.role==='Auditor')return res.status(403).json({message:'Auditor access is read-only.'});
  const entry=await closeOpenShift({user:req.user,req,note:req.body.note,reason:'manual-clock-out'});
  if(!entry)return res.status(409).json({message:'You are not clocked in.'});
  emitAttendance(req,req.user._id,entry);
  res.json({entry});
});

r.post('/corrections',async(req,res)=>{
  if(req.user.role==='Auditor')return res.status(403).json({message:'Auditor access is read-only.'});
  const entry=await TimeEntry.findOne({_id:req.body.entryId,user:req.user._id});
  if(!entry)return res.status(404).json({message:'Time entry not found.'});
  if(entry.status==='Open')return res.status(409).json({message:'Clock out before requesting a correction.'});
  if(entry.corrections.some(c=>c.status==='Pending'))return res.status(409).json({message:'A correction request is already pending.'});
  const requestedClockIn=req.body.clockIn?new Date(req.body.clockIn):entry.clockIn;
  const requestedClockOut=req.body.clockOut?new Date(req.body.clockOut):entry.clockOut;
  if(Number.isNaN(requestedClockIn.getTime())||Number.isNaN(requestedClockOut.getTime())||requestedClockOut<=requestedClockIn)return res.status(400).json({message:'Correction times are invalid.'});
  const reason=String(req.body.reason||'').trim(); if(reason.length<5)return res.status(400).json({message:'Explain why this correction is needed.'});
  entry.corrections.push({requestedBy:req.user._id,requestedClockIn,requestedClockOut,reason}); await entry.save();
  await notifyManagers(req.user,'Attendance correction requested',`${req.user.name} requested a timesheet correction.`);
  await audit({req,action:'Attendance correction requested',detail:reason,entityType:'TimeEntry',entityId:entry._id});
  res.status(201).json({entry});
});

r.get('/team',async(req,res)=>{
  if(!['Admin','Project Manager','Auditor'].includes(req.user.role))return res.status(403).json({message:'Team attendance is restricted to attendance managers.'});
  const range=parseRange(req,14); if(!range)return res.status(400).json({message:'Invalid date range.'});
  const userScope=await scopeFor(req.user);
  const users=await User.find({...userScope,active:true}).select('name email avatarUrl employeeId role title department team manager timezone').lean();
  const ids=users.map(u=>u._id);
  const [entries,liveEntries,pendingEntries]=await Promise.all([
    TimeEntry.find({user:{$in:ids},clockIn:{$gte:range.from,$lte:range.to}}).populate('user','name avatarUrl employeeId role title department manager team').sort({clockIn:-1}).lean(),
    TimeEntry.find({user:{$in:ids},status:'Open'}).populate('user','name avatarUrl employeeId role title department manager team').sort({clockIn:-1}).lean(),
    TimeEntry.find({user:{$in:ids},'corrections.status':'Pending'}).populate('user','name avatarUrl employeeId role title department manager team').sort({updatedAt:-1}).lean()
  ]);
  const live=liveEntries.map(e=>({...e,...compute(e)}));
  const pending=[];
  for(const e of pendingEntries)for(const c of e.corrections||[])if(c.status==='Pending')pending.push({entryId:e._id,user:e.user,correction:c});
  res.json({users,entries:entries.map(e=>({...e,...compute(e)})),live,pending,summary:summary(entries),range,capabilities:{canAdjust:attendanceManager(req.user),canEditEvents:attendanceManager(req.user),canReview:attendanceManager(req.user),canCreate:attendanceManager(req.user),canCloseOpen:attendanceManager(req.user),readOnly:req.user.role==='Auditor'}});
});




r.get('/exceptions',async(req,res)=>{
  if(req.user.role!=='Admin')return res.status(403).json({message:'Attendance exceptions are restricted to Admin.'});
  const now=new Date(),range=parseRange(req,14);if(!range)return res.status(400).json({message:'Invalid date range.'});
  const settings=await PayrollSettings.findOne({singleton:'default'}).lean();
  const threshold=Number(settings?.longShiftWarningHours||12)*60;
  const entries=await TimeEntry.find({clockIn:{$gte:range.from,$lte:range.to},voidedAt:null}).populate('user','name employeeId').sort({user:1,clockIn:1}).lean();
  const exceptions=[];const byUser=new Map();
  for(const entry of entries){
    const calc=compute(entry,now),name=entry.user?.name||'Employee';
    if(entry.status==='Open'&&calc.totalMinutes>threshold)exceptions.push({type:'OPEN_SHIFT',severity:'High',entryId:entry._id,user:entry.user,message:`${name} has been clocked in for ${Math.round(calc.totalMinutes/60*10)/10} hours.`});
    if(entry.status!=='Open'&&calc.totalMinutes>threshold)exceptions.push({type:'LONG_SHIFT',severity:'Warning',entryId:entry._id,user:entry.user,message:`${name} recorded a ${Math.round(calc.totalMinutes/60*10)/10}-hour shift.`});
    if((entry.corrections||[]).some(c=>c.status==='Pending'))exceptions.push({type:'CORRECTION',severity:'Review',entryId:entry._id,user:entry.user,message:`${name} has a pending attendance correction.`});
    if(entry.source==='Admin'||entry.status==='Adjusted')exceptions.push({type:'MANUAL_ADJUSTMENT',severity:'Info',entryId:entry._id,user:entry.user,message:`${name}'s shift contains an administrative adjustment.`});
    const k=id(entry.user);const arr=byUser.get(k)||[];arr.push(entry);byUser.set(k,arr);
  }
  for(const arr of byUser.values())for(let i=1;i<arr.length;i++){const a=arr[i-1],b=arr[i];if(a.clockOut&&new Date(b.clockIn)<new Date(a.clockOut))exceptions.push({type:'OVERLAP',severity:'High',entryId:b._id,user:b.user,message:`${b.user?.name||'Employee'} has overlapping shifts.`})}
  res.json({exceptions,summary:{total:exceptions.length,high:exceptions.filter(x=>x.severity==='High').length,review:exceptions.filter(x=>x.severity==='Review').length,warnings:exceptions.filter(x=>x.severity==='Warning').length},range});
});

r.get('/time-off/me',async(req,res)=>{
  const requests=await TimeOffRequest.find({user:req.user._id})
    .populate('reviewedBy','name role')
    .sort({createdAt:-1}).limit(100).lean();
  const upcoming=requests.filter(x=>['Pending','Approved'].includes(x.status)&&new Date(x.endDate)>=new Date(new Date().setHours(0,0,0,0)));
  const pto=await ptoAvailability(req.user._id);
  res.json({requests,upcoming,pto,summary:{pending:requests.filter(x=>x.status==='Pending').length,approved:upcoming.filter(x=>x.status==='Approved').length,upcomingDays:Number(upcoming.filter(x=>x.status==='Approved').reduce((n,x)=>n+(x.requestedDays||0),0).toFixed(1))}});
});

r.post('/time-off',async(req,res)=>{
  if(req.user.role==='Auditor')return res.status(403).json({message:'Auditor access is read-only.'});
  if(req.user.employmentStatus!=='Active')return res.status(409).json({message:'Only active employees can request time off.'});
  const start=dateOnly(req.body.startDate),end=dateOnly(req.body.endDate);
  if(!start||!end||end<start)return res.status(400).json({message:'Choose a valid start and end date.'});
  const portion=['Full day','Morning','Afternoon'].includes(req.body.portion)?req.body.portion:'Full day';
  if(portion!=='Full day'&&start.getTime()!==end.getTime())return res.status(400).json({message:'Partial-day leave must use the same start and end date.'});
  const type=['Vacation','Personal','Sick','Bereavement','Unpaid','Other'].includes(req.body.type)?req.body.type:'Vacation';
  const reason=String(req.body.reason||'').trim();
  if(type==='Other'&&reason.length<3)return res.status(400).json({message:'Add a short reason for Other time off.'});
  const overlap=await TimeOffRequest.findOne({user:req.user._id,status:{$in:['Pending','Approved']},startDate:{$lte:end},endDate:{$gte:start}});
  if(overlap)return res.status(409).json({message:'You already have a pending or approved request overlapping these dates.'});
  const request=await TimeOffRequest.create({user:req.user._id,type,startDate:start,endDate:end,portion,requestedDays:businessDays(start,end,portion),reason});
  await notifyManagers(req.user,'Time off requested',`${req.user.name} requested ${request.requestedDays} day${request.requestedDays===1?'':'s'} of ${type.toLowerCase()} leave.`);
  await audit({req,action:'Time off requested',detail:`${type}: ${start.toLocaleDateString()} to ${end.toLocaleDateString()}`,entityType:'TimeOffRequest',entityId:request._id,metadata:{requestedDays:request.requestedDays}});
  res.status(201).json({request});
});

r.post('/time-off/:id/cancel',async(req,res)=>{
  if(req.user.role==='Auditor')return res.status(403).json({message:'Auditor access is read-only.'});
  const request=await TimeOffRequest.findOne({_id:req.params.id,user:req.user._id});
  if(!request)return res.status(404).json({message:'Time-off request not found.'});
  if(!['Pending','Approved'].includes(request.status))return res.status(409).json({message:'This request cannot be cancelled.'});
  if(request.payrollState==='Locked')return res.status(409).json({message:'This approved leave is already locked to payroll. Create a payroll adjustment instead of changing history.'});
  if(request.status==='Approved'&&new Date(request.startDate)<new Date(new Date().setHours(0,0,0,0)))return res.status(409).json({message:'Past approved leave cannot be cancelled here. Ask a manager to correct it.'});
  request.status='Cancelled';request.cancelledAt=new Date();
  if(request.calendarEvent)await CalendarEvent.findByIdAndDelete(request.calendarEvent).catch(()=>{});
  await request.save();
  await notifyManagers(req.user,'Time off cancelled',`${req.user.name} cancelled a ${request.type.toLowerCase()} leave request.`);
  await audit({req,action:'Time off cancelled',detail:`${request.type}: ${request.startDate.toLocaleDateString()} to ${request.endDate.toLocaleDateString()}`,entityType:'TimeOffRequest',entityId:request._id});
  res.json({request});
});

r.get('/time-off/team',async(req,res)=>{
  if(!['Admin','Project Manager','Auditor'].includes(req.user.role))return res.status(403).json({message:'Team attendance is restricted to attendance managers.'});
  const userScope=await scopeFor(req.user);
  const users=await User.find({...userScope,active:true}).select('_id').lean();
  const ids=users.map(x=>x._id);
  const requests=await TimeOffRequest.find({user:{$in:ids}})
    .populate('user','name avatarUrl employeeId role title department manager team')
    .populate('reviewedBy','name role')
    .sort({createdAt:-1}).limit(250).lean();
  res.json({requests,pending:requests.filter(x=>x.status==='Pending'),capabilities:{canReview:['Admin','Project Manager'].includes(req.user.role),readOnly:req.user.role==='Auditor'}});
});

r.post('/time-off/:id/review',async(req,res)=>{
  if(!attendanceManager(req.user))return res.status(403).json({message:'Only Admin or the employee manager can review time off.'});
  const request=await TimeOffRequest.findById(req.params.id);
  if(!request)return res.status(404).json({message:'Time-off request not found.'});
  if(request.status!=='Pending')return res.status(409).json({message:'This request has already been reviewed.'});
  const target=await User.findById(request.user);
  if(!target)return res.status(404).json({message:'Employee not found.'});
  if(!(await canManage(req.user,target)))return res.status(403).json({message:'This employee is outside your time-off approval scope.'});
  const decision=req.body.decision==='Approved'?'Approved':'Declined';
  if(decision==='Approved'&&request.type!=='Unpaid'){
    const pto=await ptoAvailability(target._id,{excludeRequestId:request._id});
    const requestedHours=Number(request.requestedDays||0)*Number(pto?.standardDayHours||8);
    if(!pto||requestedHours>pto.availableHours){
      return res.status(409).json({message:`Insufficient PTO balance. ${pto?.availableHours??0} hours available; ${requestedHours} hours requested.`});
    }
  }
  request.status=decision;request.reviewedBy=req.user._id;request.reviewedAt=new Date();request.reviewNote=String(req.body.note||'').trim().slice(0,1000);
  await request.save();
  if(decision==='Approved')await createLeaveCalendar(request,req.user);
  await Notification.create({user:target._id,type:'system',title:`Time off ${decision.toLowerCase()}`,body:request.reviewNote||`${request.type} · ${request.requestedDays} day${request.requestedDays===1?'':'s'}`,href:'/attendance'}).catch(()=>{});
  await audit({req,action:`Time off ${decision.toLowerCase()}`,detail:`${target.name}: ${request.type} (${request.requestedDays} days)`,entityType:'TimeOffRequest',entityId:request._id});
  res.json({request});
});


r.post('/admin/manual-entry',async(req,res)=>{
  if(!attendanceManager(req.user))return res.status(403).json({message:'Only Admin or the employee manager can create manual attendance records.'});
  const target=await User.findById(req.body.userId);
  if(!target)return res.status(404).json({message:'Employee not found.'});
  if(!(await canManage(req.user,target)))return res.status(403).json({message:'This employee is outside your attendance scope.'});
  const clockIn=new Date(req.body.clockIn),clockOut=new Date(req.body.clockOut);
  if(Number.isNaN(clockIn.getTime())||Number.isNaN(clockOut.getTime())||clockOut<=clockIn)return res.status(400).json({message:'A valid clock-in and clock-out are required.'});
  const reason=String(req.body.reason||'').trim();
  if(reason.length<5)return res.status(400).json({message:'An audit reason is required.'});
  const overlap=await TimeEntry.exists({
    user:target._id,
    clockIn:{$lt:clockOut},
    $or:[{clockOut:{$gt:clockIn}},{status:'Open'}]
  });
  if(overlap)return res.status(409).json({message:'This manual shift overlaps an existing attendance record.'});

  const entry=new TimeEntry({
    user:target._id,
    clockIn,
    clockOut,
    status:'Adjusted',
    source:'Admin',
    editedBy:req.user._id,
    editedAt:new Date(),
    editReason:reason,
    activities:[
      {startedAt:clockIn,endedAt:clockIn,type:'Shift',code:'CLK-IN',note:'Manual shift start',countsAsWork:true,durationMinutes:0},
      {startedAt:clockOut,endedAt:clockOut,type:'Shift',code:'CLK-OUT',note:'Manual shift end',countsAsWork:true,durationMinutes:0}
    ]
  });
  Object.assign(entry,compute(entry,clockOut));
  entry.adjustmentHistory.push({
    adjustedBy:req.user._id,
    adjustedAt:new Date(),
    reason,
    before:{},
    after:{clockIn,clockOut,status:'Adjusted',totalMinutes:entry.totalMinutes,breakMinutes:entry.breakMinutes,netMinutes:entry.netMinutes}
  });
  await entry.save();
  await audit({req,action:'Manual attendance created',detail:`${target.name}: ${reason}`,entityType:'TimeEntry',entityId:entry._id,metadata:{targetUser:target._id,clockIn,clockOut,netMinutes:entry.netMinutes}});
  res.status(201).json({entry:{...entry.toObject(),user:{_id:target._id,name:target.name,employeeId:target.employeeId,role:target.role,title:target.title},...compute(entry,clockOut)}});
});

r.post('/:id/force-close',async(req,res)=>{
  if(!attendanceManager(req.user))return res.status(403).json({message:'Only Admin or the employee manager can close employee shifts.'});
  const existing=await TimeEntry.findById(req.params.id);
  if(!existing)return res.status(404).json({message:'Time entry not found.'});
  if(existing.status!=='Open')return res.status(409).json({message:'This shift is already closed.'});
  const target=await User.findById(existing.user);
  if(!target)return res.status(404).json({message:'Employee not found.'});
  if(!(await canManage(req.user,target)))return res.status(403).json({message:'This employee is outside your attendance scope.'});
  const reason=String(req.body.reason||'').trim();
  if(reason.length<5)return res.status(400).json({message:'An audit reason is required.'});
  const at=req.body.clockOut?new Date(req.body.clockOut):new Date();
  const entry=await closeOpenShift({user:target,req,at,reason:'admin-force-close',status:'Adjusted',editedBy:req.user._id,editReason:reason});
  res.json({entry});
});

r.patch('/:id/workday',async(req,res)=>{
  if(!attendanceManager(req.user))return res.status(403).json({message:'Only Admin or the employee manager can adjust attendance.'});
  const entry=await TimeEntry.findById(req.params.id);if(!entry)return res.status(404).json({message:'Time entry not found.'});
  const target=await User.findById(entry.user);if(!target)return res.status(404).json({message:'Employee not found.'});
  if(!(await canManage(req.user,target)))return res.status(403).json({message:'This employee is outside your attendance scope.'});
  const reason=String(req.body.reason||'').trim();if(reason.length<5)return res.status(400).json({message:'Adjustment reason is required.'});
  const clockIn=req.body.clockIn?new Date(req.body.clockIn):new Date(entry.clockIn);
  const clockOut=req.body.clockOut?new Date(req.body.clockOut):(entry.clockOut?new Date(entry.clockOut):null);
  if(Number.isNaN(clockIn.getTime())||!clockOut||Number.isNaN(clockOut.getTime())||clockOut<=clockIn)return res.status(400).json({message:'A valid clock-in and clock-out are required.'});

  const requestedActivities=Array.isArray(req.body.activities)?req.body.activities:[];
  if(entry.payrollState==='Locked'){
    if(requestedActivities.length){
      const originalEditable=(entry.activities||[]).filter(a=>!['CLK-IN','CLK-OUT'].includes(a.code));
      const changed=requestedActivities.some(item=>{
        const existing=originalEditable.find(a=>String(a._id)===String(item._id));
        if(!existing)return true;
        const sameStart=new Date(existing.startedAt).getTime()===new Date(item.startedAt).getTime();
        const sameEnd=(existing.endedAt?new Date(existing.endedAt).getTime():null)===(item.endedAt?new Date(item.endedAt).getTime():null);
        return !sameStart||!sameEnd||String(existing.type)!==String(item.type)||String(existing.code)!==String(item.code)||String(existing.note||'')!==String(item.note||'')||Boolean(existing.countsAsWork)!==Boolean(item.countsAsWork);
      });
      if(changed)return res.status(409).json({message:'This workday is locked to finalized payroll. Event history cannot be rewritten; only a retro shift-time adjustment can be created.'});
    }
    const originalHours=Number(entry.netMinutes||compute(entry,entry.clockOut).netMinutes)/60;
    const requestedHours=(clockOut-clockIn)/3600000;
    const adjustment=await PayrollAdjustment.create({employee:target._id,sourcePayrollRun:entry.payrollRun,sourceTimeEntry:entry._id,kind:'Hours',hours:Number((requestedHours-originalHours).toFixed(2)),reason,createdBy:req.user._id});
    await audit({req,action:'Locked workday retro adjustment created',detail:`${target.name}: ${reason}`,entityType:'PayrollAdjustment',entityId:adjustment._id,metadata:{timeEntryId:entry._id,hours:adjustment.hours}});
    return res.status(202).json({entry,adjustment,message:'Payroll is locked. A retro hours adjustment was created for the next payroll.'});
  }

  const before={clockIn:entry.clockIn,clockOut:entry.clockOut,status:entry.status,totalMinutes:entry.totalMinutes,breakMinutes:entry.breakMinutes,netMinutes:entry.netMinutes,activities:(entry.activities||[]).map(a=>a.toObject?a.toObject():a)};
  entry.clockIn=clockIn;entry.clockOut=clockOut;

  for(const incoming of requestedActivities){
    const activity=entry.activities.id(incoming._id);if(!activity)continue;
    if(['CLK-IN','CLK-OUT'].includes(activity.code))continue;
    const start=incoming.startedAt?new Date(incoming.startedAt):new Date(activity.startedAt);
    const end=incoming.endedAt?new Date(incoming.endedAt):(activity.endedAt?new Date(activity.endedAt):null);
    if(Number.isNaN(start.getTime())||(end&&Number.isNaN(end.getTime()))||(end&&end<start))return res.status(400).json({message:`${activity.code} has invalid start/end times.`});
    if(start<clockIn||start>clockOut||(end&&end>clockOut))return res.status(400).json({message:`${activity.code} must stay inside the employee shift.`});
    const type=String(incoming.type||activity.type);if(!['Shift','Break','Lunch','Meeting','Training','Coaching','Other'].includes(type))return res.status(400).json({message:'Invalid event type.'});
    const code=String(incoming.code||activity.code||'').trim().toUpperCase().replace(/[^A-Z0-9_-]/g,'').slice(0,20);if(!code)return res.status(400).json({message:'Event code is required.'});
    activity.type=type;activity.code=code;activity.startedAt=start;activity.endedAt=end;activity.note=String(incoming.note??activity.note??'').trim().slice(0,250);activity.countsAsWork=incoming.countsAsWork!==false;activity.durationMinutes=activityDuration(activity,clockOut);
  }
  const clockInMarker=(entry.activities||[]).find(a=>a.code==='CLK-IN');if(clockInMarker){clockInMarker.startedAt=clockIn;clockInMarker.endedAt=clockIn;clockInMarker.durationMinutes=0;}
  const clockOutMarker=(entry.activities||[]).find(a=>a.code==='CLK-OUT');if(clockOutMarker){clockOutMarker.startedAt=clockOut;clockOutMarker.endedAt=clockOut;clockOutMarker.durationMinutes=0;}

  entry.status='Adjusted';entry.editedBy=req.user._id;entry.editedAt=new Date();entry.editReason=reason;Object.assign(entry,compute(entry,clockOut));
  entry.adjustmentHistory.push({adjustedBy:req.user._id,adjustedAt:new Date(),reason,before,after:{clockIn:entry.clockIn,clockOut:entry.clockOut,status:entry.status,totalMinutes:entry.totalMinutes,breakMinutes:entry.breakMinutes,netMinutes:entry.netMinutes,activities:(entry.activities||[]).map(a=>a.toObject?a.toObject():a)}});
  await entry.save();
  await audit({req,action:'Attendance workday adjusted',detail:`${target.name}: ${reason}`,entityType:'TimeEntry',entityId:entry._id,metadata:{targetUser:target._id,eventCount:requestedActivities.length}});
  const populated=await TimeEntry.findById(entry._id).populate('user','name avatarUrl employeeId role title department manager team').lean();const payload={...populated,...compute(populated,populated.clockOut)};emitAttendance(req,target._id,payload);
  res.json({entry:payload,message:'Shift times and workday events were saved together.'});
});

r.patch('/:id',async(req,res)=>{
  if(!attendanceManager(req.user))return res.status(403).json({message:'Only Admin or the employee manager can adjust attendance.'});
  const entry=await TimeEntry.findById(req.params.id); if(!entry)return res.status(404).json({message:'Time entry not found.'});
  const target=await User.findById(entry.user); if(!target)return res.status(404).json({message:'Employee not found.'});
  if(!(await canManage(req.user,target)))return res.status(403).json({message:'This employee is outside your attendance scope.'});
  if(entry.payrollState==='Locked'){
    const requestedIn=req.body.clockIn?new Date(req.body.clockIn):entry.clockIn;
    const requestedOut=req.body.clockOut?new Date(req.body.clockOut):entry.clockOut;
    const reason=String(req.body.reason||'').trim();
    if(reason.length<5)return res.status(400).json({message:'Adjustment reason is required.'});
    if(!requestedOut||Number.isNaN(requestedIn.getTime())||Number.isNaN(requestedOut.getTime())||requestedOut<=requestedIn)return res.status(400).json({message:'A valid clock-in and clock-out are required.'});
    const originalHours=Number(entry.netMinutes||compute(entry,entry.clockOut).netMinutes)/60;
    const requestedHours=(requestedOut-requestedIn)/3600000;
    const adjustment=await PayrollAdjustment.create({employee:target._id,sourcePayrollRun:entry.payrollRun,sourceTimeEntry:entry._id,kind:'Hours',hours:Number((requestedHours-originalHours).toFixed(2)),reason,createdBy:req.user._id});
    await audit({req,action:'Locked attendance retro adjustment created',detail:`${target.name}: ${reason}`,entityType:'PayrollAdjustment',entityId:adjustment._id,metadata:{timeEntryId:entry._id,hours:adjustment.hours}});
    return res.status(202).json({entry,adjustment,message:'This shift is payroll-locked. A retro adjustment was created for the next payroll instead of rewriting history.'});
  }
  const clockIn=req.body.clockIn?new Date(req.body.clockIn):entry.clockIn;
  const clockOut=req.body.clockOut?new Date(req.body.clockOut):entry.clockOut;
  if(!clockOut||Number.isNaN(clockIn.getTime())||Number.isNaN(clockOut.getTime())||clockOut<=clockIn)return res.status(400).json({message:'A valid clock-in and clock-out are required.'});
  const reason=String(req.body.reason||'').trim(); if(reason.length<5)return res.status(400).json({message:'Adjustment reason is required.'});
  const before={clockIn:entry.clockIn,clockOut:entry.clockOut,status:entry.status,totalMinutes:entry.totalMinutes,breakMinutes:entry.breakMinutes,netMinutes:entry.netMinutes};
  entry.clockIn=clockIn; entry.clockOut=clockOut; entry.status='Adjusted'; entry.editedBy=req.user._id; entry.editedAt=new Date(); entry.editReason=reason; Object.assign(entry,compute(entry,clockOut));
  entry.adjustmentHistory.push({adjustedBy:req.user._id,adjustedAt:new Date(),reason,before,after:{clockIn:entry.clockIn,clockOut:entry.clockOut,status:entry.status,totalMinutes:entry.totalMinutes,breakMinutes:entry.breakMinutes,netMinutes:entry.netMinutes}});
  await entry.save();
  await audit({req,action:'Attendance adjusted',detail:`${target.name}: ${reason}`,entityType:'TimeEntry',entityId:entry._id,metadata:{targetUser:target._id}});
  res.json({entry});
});


r.patch('/:entryId/activities/:activityId',async(req,res)=>{
  if(!attendanceManager(req.user))return res.status(403).json({message:'Only Admin or the employee manager can edit work-day events.'});
  const entry=await TimeEntry.findById(req.params.entryId);if(!entry)return res.status(404).json({message:'Time entry not found.'});
  const target=await User.findById(entry.user);if(!target)return res.status(404).json({message:'Employee not found.'});
  if(!(await canManage(req.user,target)))return res.status(403).json({message:'This employee is outside your attendance scope.'});
  if(entry.payrollState==='Locked')return res.status(409).json({message:'This work day is already locked to finalized payroll. Create a retro payroll adjustment instead of rewriting paid attendance history.'});
  const activity=entry.activities.id(req.params.activityId);if(!activity)return res.status(404).json({message:'Work-day event not found.'});
  const reason=String(req.body.reason||'').trim();if(reason.length<5)return res.status(400).json({message:'An audit reason is required.'});
  const before={activity:activity.toObject(),clockIn:entry.clockIn,clockOut:entry.clockOut,totalMinutes:entry.totalMinutes,breakMinutes:entry.breakMinutes,netMinutes:entry.netMinutes};
  const start=req.body.startedAt?new Date(req.body.startedAt):new Date(activity.startedAt);
  const end=req.body.endedAt?new Date(req.body.endedAt):(activity.endedAt?new Date(activity.endedAt):null);
  if(Number.isNaN(start.getTime())||(end&&Number.isNaN(end.getTime()))||(end&&end<start))return res.status(400).json({message:'Event start/end times are invalid.'});
  if(start<new Date(entry.clockIn)||(entry.clockOut&&start>new Date(entry.clockOut))||(end&&entry.clockOut&&end>new Date(entry.clockOut)))return res.status(400).json({message:'Event times must stay inside the employee shift.'});
  if(activity.code==='CLK-IN'||activity.code==='CLK-OUT'){
    return res.status(409).json({message:'Clock-in and clock-out markers are controlled by the shift timesheet. Use Adjust timesheet to change them.'});
  }
  if(req.body.type!==undefined){const type=String(req.body.type);if(!['Shift','Break','Lunch','Meeting','Training','Coaching','Other'].includes(type))return res.status(400).json({message:'Invalid event type.'});activity.type=type}
  if(req.body.code!==undefined){const code=String(req.body.code||'').trim().toUpperCase().replace(/[^A-Z0-9_-]/g,'').slice(0,20);if(!code)return res.status(400).json({message:'Event code is required.'});activity.code=code}
  activity.startedAt=start;activity.endedAt=end;activity.note=String(req.body.note??activity.note??'').trim().slice(0,250);
  if(req.body.countsAsWork!==undefined)activity.countsAsWork=Boolean(req.body.countsAsWork);
  activity.durationMinutes=activityDuration(activity,entry.clockOut||new Date());
  entry.status='Adjusted';entry.editedBy=req.user._id;entry.editedAt=new Date();entry.editReason=reason;
  Object.assign(entry,compute(entry,entry.clockOut||new Date()));
  entry.adjustmentHistory.push({adjustedBy:req.user._id,adjustedAt:new Date(),reason,before,after:{activity:activity.toObject(),clockIn:entry.clockIn,clockOut:entry.clockOut,status:entry.status,totalMinutes:entry.totalMinutes,breakMinutes:entry.breakMinutes,netMinutes:entry.netMinutes}});
  await entry.save();
  await audit({req,action:'Attendance event adjusted',detail:`${target.name}: ${activity.type} (${activity.code}) · ${reason}`,entityType:'TimeEntry',entityId:entry._id,metadata:{activityId:activity._id,startedAt:activity.startedAt,endedAt:activity.endedAt,countsAsWork:activity.countsAsWork}});
  const populated=await TimeEntry.findById(entry._id).populate('user','name avatarUrl employeeId role title department manager team').lean();const payload={...populated,...compute(populated,populated.clockOut||new Date())};emitAttendance(req,target._id,payload);res.json({entry:payload});
});

r.post('/:entryId/corrections/:correctionId/review',async(req,res)=>{
  if(!attendanceManager(req.user))return res.status(403).json({message:'Only Admin or the employee manager can review corrections.'});
  const entry=await TimeEntry.findById(req.params.entryId); if(!entry)return res.status(404).json({message:'Time entry not found.'});
  const target=await User.findById(entry.user); if(!target)return res.status(404).json({message:'Employee not found.'});
  if(!(await canManage(req.user,target)))return res.status(403).json({message:'This employee is outside your attendance scope.'});
  const correction=entry.corrections.id(req.params.correctionId); if(!correction)return res.status(404).json({message:'Correction request not found.'});
  if(correction.status!=='Pending')return res.status(409).json({message:'This correction has already been reviewed.'});
  const decision=req.body.decision==='Approved'?'Approved':'Declined'; correction.status=decision; correction.reviewedBy=req.user._id; correction.reviewedAt=new Date(); correction.reviewNote=String(req.body.note||'').trim().slice(0,500);
  if(decision==='Approved'){
    if(entry.payrollState==='Locked'){
      const requestedIn=correction.requestedClockIn||entry.clockIn,requestedOut=correction.requestedClockOut||entry.clockOut;
      const originalHours=Number(entry.netMinutes||compute(entry,entry.clockOut).netMinutes)/60,requestedHours=(new Date(requestedOut)-new Date(requestedIn))/3600000;
      await PayrollAdjustment.create({employee:target._id,sourcePayrollRun:entry.payrollRun,sourceTimeEntry:entry._id,kind:'Hours',hours:Number((requestedHours-originalHours).toFixed(2)),reason:`Approved attendance correction: ${correction.reason}`,createdBy:req.user._id});
    }else{
      const before={clockIn:entry.clockIn,clockOut:entry.clockOut,status:entry.status,totalMinutes:entry.totalMinutes,breakMinutes:entry.breakMinutes,netMinutes:entry.netMinutes};
      entry.clockIn=correction.requestedClockIn||entry.clockIn; entry.clockOut=correction.requestedClockOut||entry.clockOut; entry.status='Adjusted'; entry.editedBy=req.user._id; entry.editedAt=new Date(); entry.editReason=`Approved correction: ${correction.reason}`; Object.assign(entry,compute(entry,entry.clockOut));
      entry.adjustmentHistory.push({adjustedBy:req.user._id,adjustedAt:new Date(),reason:entry.editReason,before,after:{clockIn:entry.clockIn,clockOut:entry.clockOut,status:entry.status,totalMinutes:entry.totalMinutes,breakMinutes:entry.breakMinutes,netMinutes:entry.netMinutes}});
    }
  }
  await entry.save();
  await Notification.create({user:target._id,type:'system',title:`Attendance correction ${decision.toLowerCase()}`,body:correction.reviewNote||correction.reason,href:'/attendance'}).catch(()=>{});
  await audit({req,action:`Attendance correction ${decision.toLowerCase()}`,detail:`${target.name}: ${correction.reason}`,entityType:'TimeEntry',entityId:entry._id});
  res.json({entry});
});

export default r;
